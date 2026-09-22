import { handleOptions, json } from '../_shared/cors.ts';
import { AuthError, requireUser } from '../_shared/auth.ts';

const systemPrompt = `You extract one handwritten church financial form from an image.
Return JSON only with these keys: name, tithe, faithPromise, firstfruits, paymentType, confidence.
name is the contributor name. Each amount is a decimal number using a dot or null when absent.
Read the euro amount written beside each labeled category at the top of the form. Use the category label and its adjacent field as the primary evidence; checkboxes may be faint, empty, or difficult to see and must not cause a clearly written category amount to be ignored.
tithe is the DÍZIMOS amount. faithPromise is the PROVEDOR or OFERTAS amount, stored as one combined category. firstfruits is the PRIMÍCIAS amount. On this form layout, PRIMÍCIAS is the upper-right euro field and must be read independently from OFERTAS directly below it.
Do not use the form total, amount written in words, contributor number, date, or any other number as an income value. Only return null when the labeled category field is genuinely blank or unreadable. Never invent a value.
paymentType should be one of "Espécie", "Mbway", "Transferência", or "Outro".
Use null for fields you cannot read and confidence from 0 to 1.
Do not guess unreadable digits.`;

Deno.serve(async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    await requireUser(req);
    const apiKey = Deno.env.get('OPENAI_API_KEY');
    if (!apiKey) return json({ error: 'Income OCR is not configured. Add OPENAI_API_KEY to Supabase Edge Function secrets.' }, 503);

    const body = await req.json() as { imageBase64?: unknown; mimeType?: unknown };
    if (typeof body.imageBase64 !== 'string' || body.imageBase64.length < 100) {
      return json({ error: 'A camera image is required.' }, 400);
    }
    const mimeType = typeof body.mimeType === 'string' && body.mimeType.startsWith('image/') ? body.mimeType : 'image/jpeg';
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: Deno.env.get('INCOME_OCR_MODEL') ?? 'gpt-4.1-mini',
        temperature: 0,
        input: [{ role: 'user', content: [
          { type: 'input_text', text: systemPrompt },
          { type: 'input_image', image_url: `data:${mimeType};base64,${body.imageBase64}` },
        ] }],
      }),
    });
    const payload = await response.json() as Record<string, unknown>;
    if (!response.ok) return json({ error: 'Income OCR provider failed.', details: payload.error ?? null }, 502);
    const outputText = extractOutputText(payload);
    const parsed = JSON.parse(outputText) as Record<string, unknown>;
    return json({
      name: typeof parsed.name === 'string' ? parsed.name.trim() : null,
      tithe: amountValue(parsed.tithe),
      faithPromise: amountValue(parsed.faithPromise),
      firstfruits: amountValue(parsed.firstfruits),
      paymentType: typeof parsed.paymentType === 'string' ? parsed.paymentType : 'Espécie',
      confidence: typeof parsed.confidence === 'number' ? Math.max(0, Math.min(1, parsed.confidence)) : 0,
    });
  } catch (error) {
    const status = error instanceof AuthError ? error.status : 500;
    return json({ error: error instanceof Error ? error.message : 'Income OCR failed.' }, status);
  }
});

function amountValue(value: unknown): number | null {
  const amount = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.replace(',', '.')) : NaN;
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function extractOutputText(payload: Record<string, unknown>): string {
  if (typeof payload.output_text === 'string') return payload.output_text;
  const output = Array.isArray(payload.output) ? payload.output : [];
  const texts: string[] = [];
  for (const item of output) {
    if (!item || typeof item !== 'object') continue;
    const content = Array.isArray((item as Record<string, unknown>).content) ? (item as Record<string, unknown>).content : [];
    for (const part of content) {
      if (part && typeof part === 'object' && typeof (part as Record<string, unknown>).text === 'string') texts.push((part as Record<string, unknown>).text as string);
    }
  }
  const text = texts.join('').trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  if (!text) throw new Error('Income OCR returned no structured result.');
  return text;
}
