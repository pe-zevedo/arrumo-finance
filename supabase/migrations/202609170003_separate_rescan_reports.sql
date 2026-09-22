begin;

-- Retain a service-only rollback copy before changing or moving any records.
create schema if not exists income_migration_backup;
revoke all on schema income_migration_backup from public, anon, authenticated;
create table income_migration_backup.before_rescan_split as
select 'income_entries'::text as source_table, to_jsonb(t) as record from public.income_entries t where user_id='00000000-0000-0000-0000-000000000000'
union all select 'income_reports', to_jsonb(t) from public.income_reports t where user_id='00000000-0000-0000-0000-000000000000'
union all select 'income_evidence', to_jsonb(t) from public.income_evidence t where user_id='00000000-0000-0000-0000-000000000000'
union all select 'income_monthly_reports', to_jsonb(t) from public.income_monthly_reports t where user_id='00000000-0000-0000-0000-000000000000'
union all select 'income_financial_name_mappings', to_jsonb(t) from public.income_financial_name_mappings t where user_id='00000000-0000-0000-0000-000000000000';

alter table public.income_reports
  add column treasurer_name text not null default '',
  add column presbyter_name text not null default '',
  add column revision integer not null default 1,
  add column last_commit_id uuid,
  add column sync_pending boolean not null default false,
  add column sync_error text,
  add column sync_lock_until timestamptz,
  add column onedrive_drive_id text,
  add column xlsx_item_id text,
  add column pdf_item_id text,
  add column deposit_cash_cents bigint not null default 0;
alter table public.income_entries add column annual_template_name text;
alter table public.income_evidence
  add column entry_id uuid,
  add column pending_delete boolean not null default false;

-- Capture the existing deposit contribution once. Historical edits must not
-- change an amount that the user may already have deposited/reset.
update public.income_reports r set deposit_cash_cents = r.offering_cents + coalesce((
  select sum(tithe_cents + faith_promise_cents + firstfruits_cents) from (
    select distinct contributor_name, tithe_cents, faith_promise_cents, firstfruits_cents, payment_type
    from public.income_entries e where e.user_id = r.user_id and e.week_start = r.week_start
      and lower(trim(payment_type)) = 'espécie'
  ) amounts
), 0);

-- Older reports predate snapshots. Their database rows, never their RFS files,
-- provide the initial editing snapshot (using the existing overview dedupe rule).
update public.income_reports r set entries_snapshot = coalesce((
  select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.contributor_name,
    'titheCents', e.tithe_cents, 'faithPromiseCents', e.faith_promise_cents,
    'firstfruitsCents', e.firstfruits_cents, 'paymentType', e.payment_type)
    order by e.created_at, e.id)
  from (select distinct on (contributor_name,tithe_cents,faith_promise_cents,firstfruits_cents,payment_type) *
    from public.income_entries where user_id = r.user_id and week_start = r.week_start
    order by contributor_name,tithe_cents,faith_promise_cents,firstfruits_cents,payment_type,created_at,id) e
), '[]') where jsonb_array_length(entries_snapshot) = 0;

update public.income_reports r set entries_snapshot = (
  select jsonb_agg(s.value || jsonb_build_object('id', coalesce((
    select e.id from public.income_entries e
    where e.user_id = r.user_id and e.week_start = r.week_start
      and e.contributor_name = s.value->>'name'
      and e.tithe_cents = (s.value->>'titheCents')::bigint
      and e.faith_promise_cents = (s.value->>'faithPromiseCents')::bigint
      and e.firstfruits_cents = (s.value->>'firstfruitsCents')::bigint
      and e.payment_type = s.value->>'paymentType'
    order by e.created_at,e.id limit 1
  ), gen_random_uuid())) order by s.ordinality)
  from jsonb_array_elements(r.entries_snapshot) with ordinality s
) where jsonb_array_length(entries_snapshot) > 0;

-- Ambiguous photo links are intentionally not guessed.
update public.income_evidence e set entry_id = (
  select (s.value->>'id')::uuid from public.income_reports r,
    lateral jsonb_array_elements(r.entries_snapshot) s
  where r.user_id = e.user_id and r.week_start = e.week_start
    and lower(trim(s.value->>'name')) = lower(trim(e.contributor_name))
  group by s.value->>'id'
) where (select count(distinct s.value->>'id') from public.income_reports r,
  lateral jsonb_array_elements(r.entries_snapshot) s
  where r.user_id = e.user_id and r.week_start = e.week_start
    and lower(trim(s.value->>'name')) = lower(trim(e.contributor_name))) = 1;

create table public.rescan_income_entries (like public.income_entries including all);
create table public.rescan_income_reports (like public.income_reports including all);
create table public.rescan_income_evidence (like public.income_evidence including all);
create table public.rescan_income_monthly_reports (like public.income_monthly_reports including all);
create table public.rescan_income_financial_name_mappings (like public.income_financial_name_mappings including all);

do $$
declare t text;
begin
  foreach t in array array['rescan_income_entries','rescan_income_reports','rescan_income_evidence',
    'rescan_income_monthly_reports','rescan_income_financial_name_mappings'] loop
    execute format('alter table public.%I add foreign key (user_id) references auth.users(id) on delete cascade', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('create policy "Read own re-scan records" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
  end loop;
end $$;
create trigger rescan_income_reports_updated before update on public.rescan_income_reports
for each row execute function public.set_updated_at();
create trigger rescan_income_mappings_updated before update on public.rescan_income_financial_name_mappings
for each row execute function public.set_updated_at();

-- The approved migration is limited to this account and these report dates.
do $$
declare
  owner_id constant uuid := '00000000-0000-0000-0000-000000000000';
  t text;
  before_count bigint;
  after_count bigint;
  before_total bigint;
begin
  select coalesce(sum(amount_cents),0) into before_total from public.income_entries
    where user_id = owner_id and week_start >= '2026-01-01' and week_start < '2026-05-01';
  foreach t in array array['entries','reports','evidence'] loop
    execute format('select count(*) from public.income_%I where user_id = $1 and week_start >= ''2026-01-01'' and week_start < ''2026-05-01''', t) into before_count using owner_id;
    execute format('insert into public.rescan_income_%I select * from public.income_%I where user_id = $1 and week_start >= ''2026-01-01'' and week_start < ''2026-05-01''', t,t) using owner_id;
    execute format('select count(*) from public.rescan_income_%I where user_id = $1 and week_start >= ''2026-01-01'' and week_start < ''2026-05-01''', t) into after_count using owner_id;
    if before_count <> after_count then raise exception 'Migration count mismatch for %', t; end if;
    execute format('delete from public.income_%I where user_id = $1 and week_start >= ''2026-01-01'' and week_start < ''2026-05-01''', t) using owner_id;
  end loop;
  if before_total <> (select coalesce(sum(amount_cents),0) from public.rescan_income_entries where user_id = owner_id) then
    raise exception 'Migration value mismatch';
  end if;
  insert into public.rescan_income_monthly_reports select * from public.income_monthly_reports
    where user_id = owner_id and month_key >= '2026-01' and month_key <= '2026-04';
  delete from public.income_monthly_reports where user_id = owner_id and month_key >= '2026-01' and month_key <= '2026-04';
  -- Each mode receives an independent copy of confirmed aliases; future edits are isolated.
  insert into public.rescan_income_financial_name_mappings select * from public.income_financial_name_mappings where user_id = owner_id;
end $$;

-- Backend-only atomic replacement with mode-specific locks and optimistic version checks.
create function public.save_income_report(
  p_user_id uuid, p_rescan boolean, p_week date, p_entries jsonb, p_offering bigint,
  p_treasurer text, p_presbyter text, p_expected_revision integer, p_commit_id uuid,
  p_file_name text, p_storage_path text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  prefix text := case when p_rescan then 'rescan_income_' else 'income_' end;
  old_report jsonb;
  saved jsonb;
  item jsonb;
  cash bigint;
  next_revision integer;
  entry_ids uuid[];
  clash boolean;
begin
  if p_rescan is null or p_commit_id is null or jsonb_typeof(p_entries) <> 'array' or p_offering < 0
    or extract(dow from p_week) <> 0 then raise exception 'Invalid report'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || prefix, 0));
  execute format('select to_jsonb(r) from %I r where user_id=$1 and week_start=$2 for update', prefix || 'reports') into old_report using p_user_id,p_week;
  if old_report->>'last_commit_id' = p_commit_id::text then return old_report; end if;
  if old_report is not null and (old_report->>'sync_lock_until')::timestamptz > now() then raise exception 'Report is being synced; retry shortly'; end if;
  if old_report is not null and (p_expected_revision is null or p_expected_revision <> (old_report->>'revision')::integer) then
    raise exception 'Report changed. Reopen it before saving';
  end if;
  if old_report is null and p_expected_revision is not null then raise exception 'Report no longer exists'; end if;
  if old_report is not null and (old_report->>'sync_pending')::boolean then raise exception 'Finish syncing the previous save before editing'; end if;
  select coalesce(array_agg((e->>'id')::uuid), '{}') into entry_ids from jsonb_array_elements(p_entries) e;
  if cardinality(entry_ids) <> (select count(distinct x) from unnest(entry_ids) x) then raise exception 'Duplicate entry IDs'; end if;
  execute format('select exists(select 1 from %I where id=any($1) and (user_id<>$2 or week_start<>$3))', prefix || 'entries') into clash using entry_ids,p_user_id,p_week;
  if clash then raise exception 'An entry belongs to another report'; end if;
  execute format('update %I set pending_delete=true where user_id=$1 and week_start=$2 and entry_id is not null and not (entry_id=any($3))', prefix || 'evidence') using p_user_id,p_week,entry_ids;
  execute format('delete from %I where user_id=$1 and week_start=$2', prefix || 'entries') using p_user_id,p_week;
  cash := p_offering;
  for item in select * from jsonb_array_elements(p_entries) loop
    if length(trim(item->>'name')) = 0 or (item->>'titheCents')::bigint < 0 or (item->>'faithPromiseCents')::bigint < 0 or (item->>'firstfruitsCents')::bigint < 0 then raise exception 'Invalid entry values'; end if;
    execute format('insert into %I (id,user_id,week_start,contributor_name,amount_cents,income_type,payment_type,tithe_cents,faith_promise_cents,offering_cents,provider_cents,firstfruits_cents,annual_template_name) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,0,$10,$11)', prefix || 'entries')
      using (item->>'id')::uuid,p_user_id,p_week,item->>'name',
      (item->>'titheCents')::bigint + (item->>'faithPromiseCents')::bigint + (item->>'firstfruitsCents')::bigint,
      case when (item->>'titheCents')::bigint > 0 then 'tithe' else 'faith_promise' end,
      item->>'paymentType',(item->>'titheCents')::bigint,(item->>'faithPromiseCents')::bigint,(item->>'firstfruitsCents')::bigint,item->>'annualTemplateName';
    if item->>'paymentType' = 'Espécie' then cash := cash + (item->>'titheCents')::bigint + (item->>'faithPromiseCents')::bigint + (item->>'firstfruitsCents')::bigint; end if;
  end loop;
  next_revision := coalesce((old_report->>'revision')::integer,0) + 1;
  cash := coalesce((old_report->>'deposit_cash_cents')::bigint,cash);
  execute format('insert into %I as r (user_id,week_start,file_name,storage_path,offering_cents,entries_snapshot,treasurer_name,presbyter_name,revision,last_commit_id,sync_pending,deposit_cash_cents) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true,$11) on conflict (user_id,week_start) do update set file_name=excluded.file_name,storage_path=excluded.storage_path,offering_cents=excluded.offering_cents,entries_snapshot=excluded.entries_snapshot,treasurer_name=excluded.treasurer_name,presbyter_name=excluded.presbyter_name,revision=excluded.revision,last_commit_id=excluded.last_commit_id,sync_pending=true,sync_error=null returning to_jsonb(r)', prefix || 'reports')
    into saved using p_user_id,p_week,p_file_name,p_storage_path,p_offering,p_entries,p_treasurer,p_presbyter,next_revision,p_commit_id,cash;
  return saved;
end $$;
revoke all on function public.save_income_report(uuid,boolean,date,jsonb,bigint,text,text,integer,uuid,text,text) from public,anon,authenticated;
grant execute on function public.save_income_report(uuid,boolean,date,jsonb,bigint,text,text,integer,uuid,text,text) to service_role;

-- Serialize cloud publishing for all reports in one mode so the annual workbook
-- cannot be overwritten with an older parallel save.
create table public.income_sync_locks (
  user_id uuid not null references auth.users(id) on delete cascade,
  rescan boolean not null,
  token uuid not null,
  expires_at timestamptz not null,
  primary key (user_id,rescan)
);
alter table public.income_sync_locks enable row level security;
revoke all on public.income_sync_locks from anon,authenticated;
grant all on public.income_sync_locks to service_role;

create function public.lock_income_sync(p_user_id uuid,p_rescan boolean,p_week date,p_revision integer,p_token uuid) returns boolean
language plpgsql security definer set search_path=public as $$
declare prefix text := case when p_rescan then 'rescan_income_' else 'income_' end; acquired uuid; matched integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || prefix,0));
  insert into income_sync_locks values(p_user_id,p_rescan,p_token,now()+interval '5 minutes')
  on conflict(user_id,rescan) do update set token=excluded.token,expires_at=excluded.expires_at
  where income_sync_locks.expires_at < now() returning token into acquired;
  if acquired is null then return false; end if;
  execute format('update %I set sync_lock_until=now()+interval ''5 minutes'' where user_id=$1 and week_start=$2 and revision=$3',prefix || 'reports') using p_user_id,p_week,p_revision;
  get diagnostics matched = row_count;
  if matched = 0 then delete from income_sync_locks where token=p_token; return false; end if;
  return true;
end $$;
revoke all on function public.lock_income_sync(uuid,boolean,date,integer,uuid) from public,anon,authenticated;
grant execute on function public.lock_income_sync(uuid,boolean,date,integer,uuid) to service_role;

commit;
