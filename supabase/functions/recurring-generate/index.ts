import { adminClient, AuthError, isCronRequest, requireUser } from '../_shared/auth.ts';
import { handleOptions, json } from '../_shared/cors.ts';
import { dueDateForMonth, monthAtOffset, validMonthStart } from '../_shared/recurring.ts';

interface RecurringRuleRow {
  id: string;
  user_id: string;
  creditor: string;
  amount_cents: number | string;
  currency: string;
  due_day: number;
  payment_parts_total: number | null;
  start_month: string;
  end_month: string | null;
  active: boolean;
  notes: string | null;
  category: string | null;
}

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const cron = isCronRequest(req);
    const user = cron ? null : await requireUser(req);
    const body = await req.json().catch(() => ({})) as {
      ruleId?: string;
      monthsAhead?: number;
      baseMonth?: string;
    };
    const requestedMonthsAhead = Number(body.monthsAhead ?? 0);
    const monthsAhead = Number.isFinite(requestedMonthsAhead)
      ? Math.min(36, Math.max(0, Math.floor(requestedMonthsAhead)))
      : 0;
    const baseMonth = validMonthStart(body.baseMonth) ? body.baseMonth : undefined;
    const admin = adminClient();

    let query = admin.from('recurring_rules').select('*').eq('active', true);
    if (user) query = query.eq('user_id', user.id);
    if (body.ruleId) query = query.eq('id', body.ruleId);

    const { data, error } = await query;
    if (error) throw error;
    const rules = (data ?? []) as RecurringRuleRow[];
    const rows: Record<string, unknown>[] = [];

    for (const rule of rules) {
      for (let offset = 0; offset <= monthsAhead; offset += 1) {
        const month = monthAtOffset(offset, baseMonth);
        if (month < rule.start_month) continue;
        if (rule.end_month && month > rule.end_month) continue;
        const dueDate = dueDateForMonth(month, rule.due_day);
        rows.push({
          user_id: rule.user_id,
          creditor: rule.creditor,
          amount_cents: Number(rule.amount_cents),
          currency: rule.currency,
          due_date: dueDate,
          expense_date: dueDate,
          status: 'pending',
          source: 'recurring',
          notes: rule.notes,
          category: rule.category,
          payment_parts_total: rule.payment_parts_total ?? 1,
          payment_parts_paid: 0,
          recurring_rule_id: rule.id,
          occurrence_month: month,
        });
      }
    }

    if (!rows.length) return json({ attempted: 0, generated: 0 });
    const { data: inserted, error: insertError } = await admin
      .from('expenses')
      .upsert(rows, {
        onConflict: 'recurring_rule_id,occurrence_month',
        ignoreDuplicates: true,
      })
      .select('id');
    if (insertError) throw insertError;

    return json({ attempted: rows.length, generated: inserted?.length ?? 0 });
  } catch (error) {
    const status = error instanceof AuthError ? error.status : 500;
    return json({ error: error instanceof Error ? error.message : 'Unknown error' }, status);
  }
});
