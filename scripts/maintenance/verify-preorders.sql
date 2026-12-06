-- Exercise the installed guard only on a temporary table: no customer orders,
-- notifications, gifts, print jobs or sales analytics are created.
begin;
create temporary table mm_preorder_probe(
 timing text,requested_date date,requested_time time,fulfillment text
) on commit drop;
create trigger preorder_probe before insert on mm_preorder_probe
 for each row execute function missmaki_guard.preorder_lead_guard();
do $$
declare schedule jsonb; method text; rejected boolean; tm timestamp=now() at time zone 'Europe/Moscow'; first_slot timestamp;
begin
 if not exists(select 1 from pg_trigger where tgrelid='public.orders'::regclass and tgname='preorder_lead_guard' and not tgisinternal and tgenabled in ('O','A') and tgfoid='missmaki_guard.preorder_lead_guard()'::regprocedure) then
  raise exception 'Production preorder guard is not enabled';
 end if;
 schedule=public.preorder_schedule(null);
 if (schedule->>'leadMinutes')::integer is distinct from 120 then raise exception 'Wrong preorder lead time';end if;
 first_slot=(schedule->>'date')::date+(schedule->'slots'->>0)::time;
 if first_slot is null or first_slot<tm+interval '2 hours' then raise exception 'Invalid public schedule';end if;
 foreach method in array array['delivery','pickup'] loop
  insert into mm_preorder_probe values('asap',null,null,method);
  rejected=false;
  begin
   insert into mm_preorder_probe values('preorder',tm::date,tm::time,method);
  exception when raise_exception then
   if position('2 часа' in sqlerrm)=0 then raise;end if;
   rejected=true;
  end;
  if not rejected then raise exception 'Early preorder was not rejected';end if;
  insert into mm_preorder_probe values('preorder',first_slot::date,first_slot::time,method);
 end loop;
 if (select count(*) from mm_preorder_probe)<>4 then raise exception 'Preorder probe failed';end if;
end$$;
commit;
