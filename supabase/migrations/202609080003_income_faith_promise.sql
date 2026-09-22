-- Promessa de fé is one value; Oferta and Provedor are legacy input columns.
alter table public.income_entries
  add column if not exists faith_promise_cents bigint not null default 0 check (faith_promise_cents >= 0);

update public.income_entries
set faith_promise_cents = offering_cents + provider_cents
where faith_promise_cents = 0
  and offering_cents + provider_cents > 0;
