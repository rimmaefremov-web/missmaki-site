-- Additive policy only. Existing orders, payment, gifts and printing are unchanged.
begin;
create or replace function missmaki_guard.preorder_free_slots(p_date date,p_now timestamptz) returns table(slot timestamp) language sql stable security definer set search_path='' as $$
 select s from generate_series(p_date+time '13:30',p_date+time '23:00',interval '30 minutes') s
 where p_date between (p_now at time zone 'Europe/Moscow')::date and (p_now at time zone 'Europe/Moscow')::date+30
 and s >= (p_now at time zone 'Europe/Moscow')+interval '2 hours'
 and not exists(select 1 from public.orders o where o.requested_date=s::date and o.requested_time=s::time and o.timing='preorder' and o.status in ('new','accepted'))
$$;
revoke all on function missmaki_guard.preorder_free_slots(date,timestamptz) from public,anon,authenticated;
create or replace function missmaki_guard.preorder_lead_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare tm timestamp=now() at time zone 'Europe/Moscow';
begin
 if new.timing='preorder' and (new.requested_date is null or new.requested_time is null or new.requested_date<tm::date or new.requested_date>tm::date+30 or new.requested_time<time '13:30' or new.requested_time>time '23:00' or extract(minute from new.requested_time) not in (0,30) or extract(second from new.requested_time)<>0 or new.requested_date+new.requested_time<tm+interval '2 hours') then
  raise exception 'Предзаказы принимаются минимум за 2 часа до желаемого времени получения. Выберите доступное время';
 end if;
 return new;
end$$;
revoke all on function missmaki_guard.preorder_lead_guard() from public,anon,authenticated;
drop trigger if exists preorder_lead_guard on public.orders;
create trigger preorder_lead_guard before insert on public.orders for each row execute function missmaki_guard.preorder_lead_guard();
create or replace function public.availability(p_date date,p_time time) returns jsonb language sql stable security definer set search_path='' as $$
 with free as (select slot from missmaki_guard.preorder_free_slots(p_date,now())), alternatives as (select slot from free order by abs(extract(epoch from (slot-(p_date+p_time)))) limit 3)
 select jsonb_build_object('ok',true,'available',exists(select 1 from free where slot=p_date+p_time),'alternatives',(select coalesce(jsonb_agg(to_char(slot,'HH24:MI') order by slot),'[]') from alternatives))
$$;
create or replace function public.preorder_schedule(p_date date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date=(now() at time zone 'Europe/Moscow')::date; d date; times jsonb;
begin
 if p_date is not null and p_date>today+30 then raise exception 'Выберите дату в ближайшие 30 дней';end if;
 for d in select generate_series(greatest(coalesce(p_date,today),today),today+30,interval '1 day')::date loop
  select coalesce(jsonb_agg(to_char(slot,'HH24:MI') order by slot),'[]') into times from missmaki_guard.preorder_free_slots(d,now());
  if jsonb_array_length(times)>0 then return jsonb_build_object('date',d,'slots',times,'leadMinutes',120,'serverNow',now());end if;
 end loop;
 return jsonb_build_object('date',null,'slots','[]'::jsonb,'leadMinutes',120,'serverNow',now());
end$$;
revoke all on function public.preorder_schedule(date) from public,anon,authenticated;
grant execute on function public.preorder_schedule(date) to anon,authenticated;
notify pgrst,'reload schema';
do $$begin if has_function_privilege('anon','missmaki_guard.preorder_free_slots(date,timestamptz)','execute') or has_function_privilege('authenticated','missmaki_guard.preorder_lead_guard()','execute') then raise exception '013: selfChecks failed';end if;end$$;
select jsonb_build_object('installed',true,'migration','013','selfChecks','passed','leadMinutes',120) result;
commit;
