-- Run this whole file in Supabase → SQL Editor once per project (cloud backup tables + RLS).
-- Free tier: large embedded clips (base64 in JSON) can approach row limits—monitor backup size.
--
-- OAuth checklist (.env.example has the same; secrets never belong in .env):
--   GitHub OAuth App callback URL → https://<project-ref>.supabase.co/auth/v1/callback
--   Supabase Auth → Providers → GitHub → Client ID + Secret from GitHub
--   Supabase Auth → Redirect URLs → learnlanguages://oauth/auth/callback + localhost web URLs
--     (see oauthGithub.ts — dummy host oauth; scheme from app.json)

create table if not exists public.user_app_data (
  user_id uuid primary key references auth.users (id) on delete cascade not null,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.user_app_data enable row level security;

drop policy if exists "user_app_data_select_own" on public.user_app_data;
create policy "user_app_data_select_own"
  on public.user_app_data for select
  using (auth.uid() = user_id);

drop policy if exists "user_app_data_insert_own" on public.user_app_data;
create policy "user_app_data_insert_own"
  on public.user_app_data for insert
  with check (auth.uid() = user_id);

drop policy if exists "user_app_data_update_own" on public.user_app_data;
create policy "user_app_data_update_own"
  on public.user_app_data for update
  using (auth.uid() = user_id);
