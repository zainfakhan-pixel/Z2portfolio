-- Apply once in a new Supabase project. Keep signups closed after inviting the owner.
begin;
create table public.z2_lots (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid() references auth.users(id),
 account_name text not null check(length(trim(account_name))>0),
 symbol text not null check(length(trim(symbol))>0),
 side text not null check(side in ('BUY','SELL')),
 strategy text, notes text, entry_date date,
 units numeric(22,8) not null check(units>0),
 entry_price numeric(22,8) not null check(entry_price>=0),
 currency text not null default 'INR' check(currency in ('INR','USD')),
 created_at timestamptz not null default now(),
 unique(owner_id,id)
);
create table public.z2_exits (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid(),
 lot_id uuid not null, exit_date date not null,
 units numeric(22,8) not null check(units>0),
 exit_price numeric(22,8) not null check(exit_price>=0),
 fees numeric(22,8) not null default 0 check(fees>=0),
 created_at timestamptz not null default now(),
 foreign key(owner_id,lot_id) references public.z2_lots(owner_id,id)
);
create index z2_exit_lookup on public.z2_exits(owner_id,lot_id);
alter table public.z2_lots enable row level security;
alter table public.z2_exits enable row level security;
revoke all on public.z2_lots,public.z2_exits from public,anon,authenticated;
grant select,insert on public.z2_lots,public.z2_exits to authenticated;
create policy own_lots on public.z2_lots for all to authenticated using(owner_id=(select auth.uid())) with check(owner_id=(select auth.uid()));
create policy own_exits on public.z2_exits for all to authenticated using(owner_id=(select auth.uid())) with check(owner_id=(select auth.uid()));
create function public.z2_check_exit() returns trigger language plpgsql security invoker set search_path='' as $$
declare available numeric; opened date;
begin
 perform pg_advisory_xact_lock(hashtextextended(new.lot_id::text,0));
 select l.units-coalesce((select sum(e.units) from public.z2_exits e where e.lot_id=l.id),0), l.entry_date
 into available,opened from public.z2_lots l where l.id=new.lot_id and l.owner_id=new.owner_id;
 if available is null or new.units>available or new.exit_date<opened or new.exit_date>(now() at time zone 'Asia/Kolkata')::date then
 raise exception 'Invalid exit date or quantity';
 end if;
 return new;
end $$;
create trigger check_z2_exit before insert on public.z2_exits for each row execute function public.z2_check_exit();
commit;