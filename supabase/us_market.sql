create table public.z2_archive (
 owner_id uuid not null default auth.uid() references auth.users(id), source_row integer not null, account_name text not null, recorded date not null,
 symbol text not null, strategy text, side text, units numeric, entry_price numeric,exit_price numeric,cost numeric,pnl numeric not null,
 primary key(owner_id,source_row));
alter table public.z2_archive enable row level security;
revoke all on public.z2_archive from public,anon,authenticated;
grant select,insert on public.z2_archive to authenticated;
create policy archive_owner on public.z2_archive for all to authenticated using(owner_id=(select auth.uid())) with check(owner_id=(select auth.uid()));
create or replace function z2_internal.snapshot(day_ date, who uuid) returns void language sql set search_path='' as $$
insert into public.z2_history
select a.owner_id,a.account_name,s.d,s.nifty50,s.nifty500,count(p.lot_id),count(p.price),
coalesce(sum(abs(p.qty)*p.entry),0),coalesce(sum(p.qty*p.price),0),coalesce(sum(p.qty*(p.price-p.entry)),0),
case when count(p.lot_id)=count(p.prev) and count(p.price)=count(p.lot_id) then coalesce(sum(p.qty*(p.price-p.prev)),0) end,
coalesce((select sum((x.exit_price-l.entry_price)*x.units*case when l.side='BUY' then 1 else -1 end-x.fees)
from public.z2_exits x join public.z2_lots l on l.id=x.lot_id where l.currency='INR' and x.owner_id=a.owner_id and l.account_name=a.account_name and x.exit_date<=s.d),0)
from (select distinct owner_id,account_name from public.z2_lots where currency='INR' and (who is null or owner_id=who) and entry_date<=day_) a
join z2_internal.sessions s on s.d=day_
left join z2_internal.positions(day_,who) p on (a.owner_id,a.account_name)=(p.owner_id,p.account_name)
group by a.owner_id,a.account_name,s.d,s.nifty50,s.nifty500
on conflict(owner_id,account_name,d) do update set (total,priced,cost,net_value,unrealized,daily,realized,nifty50,nifty500)=
(excluded.total,excluded.priced,excluded.cost,excluded.net_value,excluded.unrealized,excluded.daily,excluded.realized,excluded.nifty50,excluded.nifty500)
$$;

create table z2_internal.us_prices(symbol text,d date,price numeric not null check(price>0),primary key(symbol,d));
revoke all on z2_internal.us_prices from public,anon,authenticated;
create function z2_internal.us_quote(t text) returns date language plpgsql set search_path=pg_catalog,extensions as $$
declare j jsonb; lastday date;
begin
 if t !~ '^[A-Z][A-Z0-9.-]{0,11}$' and t<>'INR=X' then raise exception 'Invalid symbol';end if;
 perform set_config('http.curlopt_timeout_ms','5000',true);
 select content::jsonb#>'{chart,result,0}' into j from extensions.http_get('https://query1.finance.yahoo.com/v8/finance/chart/'||t||'?interval=1d&range=5d') where status=200;
 if j is null or j#>>'{meta,symbol}' is distinct from t or j#>>'{meta,currency}' is distinct from (case when t='INR=X' then 'INR' else 'USD' end) then raise exception 'Symbol or currency mismatch';end if;
 with bars as (select (to_timestamp(x::bigint) at time zone (case when t='INR=X' then 'UTC' else 'America/New_York' end))::date d,i,
 round((j#>'{indicators,quote,0,close}'->>(i::int-1))::numeric,case when t='INR=X' then 5 else 4 end) px
 from jsonb_array_elements_text(j->'timestamp') with ordinality as a(x,i)),
 saved as (insert into z2_internal.us_prices(symbol,d,price)
 select distinct on (b.d) t,b.d,b.px from bars b where b.px>0 and extract(isodow from b.d)<6
 and b.d<=(now() at time zone 'America/New_York')::date
 and (b.d<(now() at time zone 'America/New_York')::date or (now() at time zone 'America/New_York')::time>=time '16:30')
 order by b.d,i desc on conflict(symbol,d) do update set price=excluded.price returning d)
 select max(d) into lastday from saved;
 return lastday;
end $$;
create function z2_internal.us_update() returns void language plpgsql set search_path='' as $$
declare t text; lastday date;
begin
 for t in select distinct symbol from public.z2_lots l where currency='USD' and units>coalesce((select sum(e.units) from public.z2_exits e where e.lot_id=l.id),0) union select 'INR=X' loop
 begin
 lastday:=z2_internal.us_quote(t);
 if lastday is null then raise exception 'No valid bars';end if;
 exception when others then insert into z2_internal.runs(d,status) values(current_date,'US quote failed '||t||' '||sqlerrm);end;
 end loop;
end $$;
create function public.z2_us() returns table(symbol text,d date,price numeric,prev numeric) language sql stable security definer set search_path='' as $$
 select distinct on (p.symbol) p.symbol,p.d,p.price,lag(p.price) over(partition by p.symbol order by p.d) from z2_internal.us_prices p
 where auth.uid() is not null and (p.symbol='INR=X' or exists(select from public.z2_lots l where l.owner_id=auth.uid() and l.currency='USD' and l.symbol=p.symbol))
 order by p.symbol,p.d desc
$$;
revoke all on function z2_internal.us_quote(text),z2_internal.us_update(),public.z2_us() from public,anon,authenticated;
grant execute on function public.z2_us() to authenticated;
select cron.schedule('z2-us-close','15 22,23 * * 1-5',$task$select z2_internal.us_update()$task$);