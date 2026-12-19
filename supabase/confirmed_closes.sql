create table z2_internal.confirmed_closes(
 owner_id uuid not null, symbol text not null, d date not null, price numeric not null check(price>=0 and price<100000000),
 confirmed_at timestamptz not null default now(),primary key(owner_id,symbol,d));
revoke all on z2_internal.confirmed_closes from public,anon,authenticated;
create function z2_internal.confirm_prices(day_ date, prices jsonb) returns text language plpgsql set search_path='' as $$
declare u uuid; k text; v jsonb; live boolean;
begin
 if day_ is null or day_>(now() at time zone 'Asia/Kolkata')::date or prices is null or jsonb_typeof(prices)<>'object' or prices='{}'::jsonb then raise exception 'Trading date and confirmed quotes required'; end if;
 perform pg_advisory_xact_lock(453920,day_-date '2000-01-01');
 select distinct owner_id into strict u from public.z2_lots;
 live:=exists(select from z2_internal.sessions where d=day_);
 for k,v in select * from jsonb_each(prices) loop
 if jsonb_typeof(v)<>'number' or not exists(select from z2_internal.positions(day_,u) p where p.symbol=k and p.source='Missing') then raise exception 'Check open position, price or existing mark'; end if;
 insert into z2_internal.confirmed_closes(owner_id,symbol,d,price) values(u,k,day_,v::numeric) on conflict do nothing;
 if not found and not exists(select from z2_internal.confirmed_closes where owner_id=u and symbol=k and d=day_ and price=v::numeric) then raise exception 'Conflicting prior confirmation';end if;
 if live then insert into z2_internal.manual values(u,k,day_,v::numeric);end if;
 end loop;
 if live then perform z2_internal.snapshot(day_,u);
 perform z2_internal.snapshot(min(d),u) from z2_internal.sessions where d>day_ having count(*)>0;
 return 'Saved to snapshot'; end if;
 return 'Confirmed and queued for this date';
end $$;
create function z2_internal.apply_confirmed() returns trigger language plpgsql set search_path='' as $$
begin
 insert into z2_internal.manual(owner_id,symbol,d,price)
 select c.owner_id,c.symbol,c.d,c.price from z2_internal.confirmed_closes c
 where c.d=new.d and exists(select from z2_internal.positions(new.d,c.owner_id) p where p.symbol=c.symbol)
 on conflict do nothing;
 return new;
end $$;
create trigger apply_confirmed after insert on z2_internal.sessions for each row execute function z2_internal.apply_confirmed();
revoke all on function z2_internal.confirm_prices(date,jsonb),z2_internal.apply_confirmed() from public,anon,authenticated;