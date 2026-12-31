-- Run this in the Supabase dashboard: SQL Editor > New query > paste > Run.
-- It is safe to run again whenever this file changes.

-- 1. Expenses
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

-- Each person can only see and change their own expenses.
alter table public.expenses enable row level security;

drop policy if exists "read own expenses" on public.expenses;
create policy "read own expenses" on public.expenses
  for select using (auth.uid() = user_id);

drop policy if exists "add own expenses" on public.expenses;
create policy "add own expenses" on public.expenses
  for insert with check (auth.uid() = user_id);

drop policy if exists "edit own expenses" on public.expenses;
create policy "edit own expenses" on public.expenses
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "delete own expenses" on public.expenses;
create policy "delete own expenses" on public.expenses
  for delete using (auth.uid() = user_id);

-- 2. Settings: one row per person (monthly budget and their category list)
create table if not exists public.settings (
  user_id     uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  budget      numeric(10, 2),
  categories  jsonb,
  updated_at  timestamptz not null default now()
);

alter table public.settings enable row level security;

drop policy if exists "own settings" on public.settings;
create policy "own settings" on public.settings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 3. Comparison between the two people: shares only each person's total
--    for a date range, never the individual expenses.
create or replace function public.spend_totals(from_date date, to_date date)
returns table (email text, total numeric)
language sql
security definer
set search_path = public
as $$
  select u.email::text, coalesce(sum(e.amount), 0)
  from auth.users u
  left join public.expenses e
    on e.user_id = u.id and e.spent_on >= from_date and e.spent_on < to_date
  group by u.email;
$$;

revoke all on function public.spend_totals(date, date) from public, anon;
grant execute on function public.spend_totals(date, date) to authenticated;
