-- One-time holiday only, Moscow date. Protects cached clients as well as the new UI.
-- Existing orders, accepted bookings, payment, gifts, prices and printing are unchanged.
begin;
create or replace function missmaki_guard.new_year_closed(p_date date)
returns boolean language sql immutable set search_path='' as $$
 select coalesce(p_date in (date '2027-01-01',date '2027-01-02'),false)
$$;
revoke all on function missmaki_guard.new_year_closed(date) from public,anon,authenticated;

-- The existing public preorder_schedule and availability use this private function.
create or replace function missmaki_guard.preorder_free_slots(p_date date,p_now timestamptz)
returns table(slot timestamp) language sql stable security definer set search_path='' as $$
 select s from generate_series(p_date+time '13:30',p_date+time '23:00',interval '30 minutes') s
 where not missmaki_guard.new_year_closed(p_date)
 and p_date between (p_now at time zone 'Europe/Moscow')::date and (p_now at time zone 'Europe/Moscow')::date+30
 and s >= (p_now at time zone 'Europe/Moscow')+interval '2 hours'
 and not exists(select 1 from public.orders o where o.requested_date=s::date and o.requested_time=s::time and o.timing='preorder' and o.status in ('new','accepted'))
$$;
revoke all on function missmaki_guard.preorder_free_slots(date,timestamptz) from public,anon,authenticated;

-- Separate insert-only guard; migration 013's lead-time trigger remains intact.
create or replace function missmaki_guard.new_year_order_allowed(p_timing text,p_requested_date date,p_now timestamptz)
returns boolean language sql immutable set search_path='' as $$
 select not (coalesce(p_timing='asap',false) and missmaki_guard.new_year_closed((p_now at time zone 'Europe/Moscow')::date)
          or coalesce(p_timing='preorder',false) and missmaki_guard.new_year_closed(p_requested_date))
$$;
revoke all on function missmaki_guard.new_year_order_allowed(text,date,timestamptz) from public,anon,authenticated;
create or replace function missmaki_guard.new_year_order_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not missmaki_guard.new_year_order_allowed(new.timing,new.requested_date,now()) then
  raise exception '1 и 2 января MissMaki не работает';
 end if;
 return new;
end$$;
revoke all on function missmaki_guard.new_year_order_guard() from public,anon,authenticated;
drop trigger if exists new_year_order_guard on public.orders;
create trigger new_year_order_guard before insert on public.orders
 for each row execute function missmaki_guard.new_year_order_guard();
-- The trigger DDL holds a table lock through commit. Recheck existing bookings now
-- so a booking racing the preflight cannot be silently hidden by this change.
do $$begin
 if exists(select 1 from public.orders where timing='preorder'
  and requested_date in (date '2027-01-01',date '2027-01-02')
  and status in ('new','accepted') and not is_test) then
  raise exception '016: existing holiday preorders need owner review';
 end if;
 if has_function_privilege('anon','missmaki_guard.new_year_closed(date)','execute') or
 has_function_privilege('authenticated','missmaki_guard.new_year_order_allowed(text,date,timestamptz)','execute') or
 has_function_privilege('authenticated','missmaki_guard.new_year_order_guard()','execute') then
  raise exception '016: private policy permissions mismatch';
 end if;
end$$;
select jsonb_build_object('installed',true,'migration','016','selfChecks','passed') result;
commit;
