-- Store every amount written on a contributor form independently.
alter table public.income_entries
  add column if not exists tithe_cents bigint not null default 0 check (tithe_cents >= 0),
  add column if not exists offering_cents bigint not null default 0 check (offering_cents >= 0),
  add column if not exists provider_cents bigint not null default 0 check (provider_cents >= 0),
  add column if not exists firstfruits_cents bigint not null default 0 check (firstfruits_cents >= 0);

update public.income_entries
set tithe_cents = case when income_type = 'tithe' then amount_cents else 0 end,
    offering_cents = case when income_type = 'faith_promise' then amount_cents else 0 end
where tithe_cents = 0
  and offering_cents = 0
  and provider_cents = 0
  and firstfruits_cents = 0
  and amount_cents > 0;
