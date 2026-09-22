alter table public.onedrive_connections
  add column if not exists shared_folder_name text;
