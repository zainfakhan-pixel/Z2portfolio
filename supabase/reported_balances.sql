create table public.z2_balances(owner_id uuid references auth.users(id) on delete cascade,d date,balances jsonb not null check(jsonb_typeof(balances)='object'), primary key(owner_id,d));
alter table public.z2_balances enable row level security;
revoke all on public.z2_balances from public,anon,authenticated;
grant select on public.z2_balances to authenticated;
create policy read_own on public.z2_balances for select to authenticated using (owner_id=(select auth.uid()));