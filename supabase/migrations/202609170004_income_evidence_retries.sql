begin;

-- Legacy entries may have several photos. New uploads get a separate retry key
-- so simultaneous retries share one archive record without removing old photos.
alter table public.income_evidence add column upload_key uuid;
alter table public.rescan_income_evidence add column upload_key uuid;
create unique index income_evidence_upload_key on public.income_evidence(user_id, upload_key);
create unique index rescan_income_evidence_upload_key on public.rescan_income_evidence(user_id, upload_key);

commit;
