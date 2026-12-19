-- Run once after ledger.sql, in the Supabase SQL editor as project owner.
begin;
create extension if not exists pg_cron;
create extension if not exists http with schema extensions;
create schema if not exists z2_internal;
revoke all on schema z2_internal from public, anon, authenticated;
create table z2_internal.sessions(
 d date primary key, nifty50 numeric, nifty500 numeric, fetched timestamptz default now());
create table z2_internal.prices(
 d date references z2_internal.sessions, symbol text, price numeric check(price>0),
 prev numeric,primary key(d,symbol));
create table z2_internal.manual(
 owner_id uuid, symbol text, d date references z2_internal.sessions,
 price numeric not null check(price>=0), primary key(owner_id,symbol,d));
create table z2_internal.runs(ts timestamptz default now(),d date, status text);
create table public.z2_history(
 owner_id uuid, account_name text, d date, nifty50 numeric,nifty500 numeric,
 total int, priced int, cost numeric, net_value numeric, unrealized numeric,
 daily numeric, realized numeric, primary key(owner_id,account_name,d));
alter table public.z2_history enable row level security;
revoke all on public.z2_history from public,anon,authenticated;
grant select on public.z2_history to authenticated;
create policy history_owner on public.z2_history for select to authenticated using(owner_id=(select auth.uid()));

create function z2_internal.positions(day_ date, who uuid)
returns table(owner_id uuid,account_name text,lot_id uuid,symbol text,qty numeric,entry numeric,price numeric,prev numeric,source text)
language sql stable set search_path='' as $$
with active as (
select l.*,l.units-coalesce((select sum(x.units) from public.z2_exits x where x.lot_id=l.id and x.exit_date<=day_),0) as remaining
from public.z2_lots l where (who is null or l.owner_id=who) and l.entry_date<=day_ and l.currency='INR')
select a.owner_id,a.account_name,a.id,a.symbol,a.remaining*case when a.side='SELL' then -1 else 1 end,
a.entry_price,coalesce(p.price,m.price),case when p.price is not null then p.prev else pm.price end,
case when p.price is not null then 'NSE' when m.price is not null then 'Manual' else 'Missing' end
from active a left join z2_internal.prices p on p.d=day_ and p.symbol=a.symbol
left join z2_internal.manual m on m.owner_id=a.owner_id and m.symbol=a.symbol and m.d=day_
left join z2_internal.manual pm on pm.owner_id=a.owner_id and pm.symbol=a.symbol and pm.d=(select max(d) from z2_internal.sessions where d<day_)
where a.remaining>0
$$;
create function z2_internal.snapshot(day_ date, who uuid) returns void language sql set search_path='' as $$
insert into public.z2_history
select a.owner_id,a.account_name,s.d,s.nifty50,s.nifty500,count(p.lot_id),count(p.price),
coalesce(sum(abs(p.qty)*p.entry),0),coalesce(sum(p.qty*p.price),0),coalesce(sum(p.qty*(p.price-p.entry)),0),
case when count(p.lot_id)=count(p.prev) and count(p.price)=count(p.lot_id) then coalesce(sum(p.qty*(p.price-p.prev)),0) end,
coalesce((select sum((x.exit_price-l.entry_price)*x.units*case when l.side='BUY' then 1 else -1 end-x.fees)
from public.z2_exits x join public.z2_lots l on l.id=x.lot_id where x.owner_id=a.owner_id and l.account_name=a.account_name and x.exit_date<=s.d),0)
from (select distinct owner_id,account_name from public.z2_lots where (who is null or owner_id=who) and entry_date<=day_) a
join z2_internal.sessions s on s.d=day_
left join z2_internal.positions(day_,who) p on (a.owner_id,a.account_name)=(p.owner_id,p.account_name)
group by a.owner_id,a.account_name,s.d,s.nifty50,s.nifty500
on conflict(owner_id,account_name,d) do update set (total,priced,cost,net_value,unrealized,daily,realized,nifty50,nifty500)=
(excluded.total,excluded.priced,excluded.cost,excluded.net_value,excluded.unrealized,excluded.daily,excluded.realized,excluded.nifty50,excluded.nifty500)
$$;
create function public.z2_market() returns jsonb language sql security definer stable set search_path='' as $$
select jsonb_build_object('day',s.d,'marks',(select jsonb_agg(p) from z2_internal.positions(s.d,auth.uid()) p where p.owner_id=auth.uid()))
from z2_internal.sessions s where auth.uid() is not null order by d desc limit 1
$$;
create function public.z2_mark(instrument text,session_day date,mark numeric) returns void
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
if u is null or mark is null or mark<0 or mark>=100000000 or not exists
(select from z2_internal.positions(session_day,u) p where p.symbol=instrument and p.source<>'NSE')
then raise exception 'Invalid manual quote'; end if;
insert into z2_internal.manual values(u,instrument,session_day,mark)
on conflict(owner_id,symbol,d) do update set price=excluded.price;
perform z2_internal.snapshot(session_day,u);
end $$;
revoke all on function public.z2_market(),public.z2_mark(text,date,numeric) from public,anon;
grant execute on function public.z2_market(),public.z2_mark(text,date,numeric) to authenticated;
create function z2_internal.fetch(day_ date) returns text language plpgsql set search_path=pg_catalog,extensions as $$
declare csv text; idx text; n int; n50 numeric; n500 numeric; msg text;
begin
if day_>(now() at time zone 'Asia/Kolkata')::date then raise exception 'Future day'; end if;
perform pg_advisory_xact_lock(453920,day_-date '2000-01-01');
perform set_config('http.curlopt_timeout_ms','12000',true);
select content into csv from extensions.http_get('https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_'||to_char(day_,'DDMMYYYY')||'.csv') where status=200;
if csv is null or regexp_replace(upper(split_part(csv,chr(10),1)),'[[:space:]]','','g') not like '%SYMBOL,SERIES,DATE1,PREV_CLOSE,OPEN_PRICE,HIGH_PRICE,LOW_PRICE,LAST_PRICE,CLOSE_PRICE,%'
then raise exception 'No valid NSE file'; end if;
insert into z2_internal.sessions(d) values(day_) on conflict(d) do update set fetched=now();
with raw as (select string_to_array(line,',') a from unnest(string_to_array(csv,chr(10))) line)
insert into z2_internal.prices(d,symbol,price,prev)
select day_,trim(a[1]),trim(a[9])::numeric,nullif(trim(a[4])::numeric,0) from raw
where trim(a[2])='EQ' and upper(trim(a[3]))=upper(to_char(day_,'DD-Mon-YYYY'))
and trim(a[9]) ~ '^[0-9]+([.][0-9]+)?$' and trim(a[4]) ~ '^[0-9]+([.][0-9]+)?$'
on conflict(d,symbol) do update set price=excluded.price,prev=excluded.prev;
get diagnostics n=row_count;
if n<1000 or not exists(select from z2_internal.prices where d=day_ and symbol='NIFTYBEES') then raise exception 'Incomplete cash market file';end if;
begin
select content into idx from extensions.http_get('https://nsearchives.nseindia.com/content/indices/ind_close_all_'||to_char(day_,'DDMMYYYY')||'.csv') where status=200;
with raw as (select string_to_array(line,',') a from unnest(string_to_array(idx,chr(10))) line)
select max(trim(a[6])::numeric) filter(where upper(trim(a[1]))='NIFTY 50'),
max(trim(a[6])::numeric) filter(where upper(trim(a[1]))='NIFTY 500') into n50,n500 from raw
where trim(a[2])=to_char(day_,'DD-MM-YYYY') and trim(a[6]) ~ '^[0-9]+([.][0-9]+)?$';
update z2_internal.sessions set nifty50=coalesce(n50,nifty50),nifty500=coalesce(n500,nifty500) where d=day_;
exception when others then null;end;
perform z2_internal.snapshot(day_,null);
msg:=n||' quotes'||case when n50 is null or n500 is null then ' / check indices' else '' end;
insert into z2_internal.runs(d,status) values(day_,msg);return msg;
exception when others then
insert into z2_internal.runs(d,status) values(day_,sqlerrm);return sqlerrm;
end $$;
revoke all on all functions in schema z2_internal from public,anon,authenticated;
-- Rebuild affected closing balances when a user records a late fill.
create function z2_internal.after_fill() returns trigger language plpgsql security definer set search_path='' as $$
declare since_day date; k date;
begin
if tg_table_name='z2_lots' then since_day:=new.entry_date;else since_day:=new.exit_date;end if;
for k in select d from z2_internal.sessions where d>=since_day order by d loop
 perform z2_internal.snapshot(k,new.owner_id);
end loop;
return new;
end $$;
revoke all on function z2_internal.after_fill() from public,anon,authenticated;
create trigger z2_new_lot after insert on public.z2_lots for each row execute function z2_internal.after_fill();
create trigger z2_new_exit after insert on public.z2_exits for each row execute function z2_internal.after_fill();
-- UTC 13:00, 15:00, 17:00 = IST 18:30, 20:30, 22:30.
select cron.schedule('z2-evening','0 13,15,17 * * *',$job$select z2_internal.fetch((now() at time zone 'Asia/Kolkata')::date)$job$);
commit;
-- First run with the last available trading date. Check z2_internal.runs for feed failures.
