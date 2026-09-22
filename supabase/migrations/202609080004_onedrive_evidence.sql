create table if not exists public.onedrive_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email_address text,
  encrypted_access_token text not null,
  encrypted_refresh_token text not null,
  token_expires_at timestamptz not null,
  drive_id text not null,
  shared_folder_item_id text not null,
  shared_folder_url text not null,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.onedrive_connections enable row level security;

create policy "Users can view their OneDrive connection"
  on public.onedrive_connections for select
  using (auth.uid() = user_id);

create table if not exists public.income_evidence (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  week_start date not null,
  month_key text not null,
  contributor_name text not null,
  file_name text not null,
  mime_type text not null default 'image/jpeg',
  onedrive_item_id text not null,
  onedrive_path text not null,
  created_at timestamptz not null default now()
);

create index if not exists income_evidence_user_month_idx
  on public.income_evidence(user_id, month_key, week_start);

alter table public.income_evidence enable row level security;

create policy "Users can view their income evidence"
  on public.income_evidence for select
  using (auth.uid() = user_id);

create table if not exists public.income_monthly_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  month_key text not null,
  file_name text not null,
  onedrive_item_id text not null,
  onedrive_path text not null,
  created_at timestamptz not null default now(),
  unique(user_id, month_key)
);

alter table public.income_monthly_reports enable row level security;

create policy "Users can view their monthly income reports"
  on public.income_monthly_reports for select
  using (auth.uid() = user_id);
