-- Run this once in the Supabase dashboard: SQL Editor > New query > paste > Run.

create table if not exists public.expenses (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  amount      numeric(10, 2) not null check (amount > 0),
  category    text not null,
  note        text,
  spent_on    date not null default current_date,
  created_at  timestamptz not null default now()
);

create index if not exists expenses_user_date_idx
  on public.expenses (user_id, spent_on desc);

-- Row level security: every person can only see and change their own rows.
alter table public.expenses enable row level security;

drop policy if exists "read own expenses" on public.expenses;
create policy "read own expenses" on public.expenses
  for select using (auth.uid() = user_id);

drop policy if exists "add own expenses" on public.expenses;
create policy "add own expenses" on public.expenses
  for insert with check (auth.uid() = user_id);

drop policy if exists "delete own expenses" on public.expenses;
create policy "delete own expenses" on public.expenses
  for delete using (auth.uid() = user_id);
