-- PREPARED ONLY: read-only customer timing, no order/backfill/status/print changes.
-- Uses the existing persisted acceptance timestamp and minutes. Call on the
-- existing three-second order subscription instead of an additional request.
begin;
create or replace function public.customer_order_state(p_request uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('version',14,'server_now',statement_timestamp(),'order',(
 select jsonb_build_object(
  'number',o.number,'status',o.status,'minutes',o.minutes,
  'fulfillment',o.fulfillment,'timing',o.timing,
  'requested_date',o.requested_date,'requested_time',o.requested_time,
  'pickup_number',o.pickup_number,'total',o.total,'items',o.items,'is_test',o.is_test,
  'accepted_at',case when o.status='accepted' then o.updated_at end,
  'ready_at',case when o.status='accepted' then case
   when o.timing='preorder' then (o.requested_date+o.requested_time) at time zone 'Europe/Moscow'
   when o.minutes is not null then o.updated_at+make_interval(mins=>o.minutes)
  end end)
 from public.orders o where o.customer_id=auth.uid() and o.request_id=p_request
 ))
$$;
revoke all on function public.customer_order_state(uuid) from public,anon,authenticated;
grant execute on function public.customer_order_state(uuid) to authenticated;
do $$begin
 if (select prosecdef from pg_proc where oid='public.customer_order_state(uuid)'::regprocedure)
 or has_function_privilege('anon','public.customer_order_state(uuid)','execute')
 or not has_function_privilege('authenticated','public.customer_order_state(uuid)','execute')
 or public.customer_order_state(null)->>'version'<>'14'
 or public.customer_order_state(null)->'order'<>'null'::jsonb then
  raise exception '014: read-only timing selfChecks failed';
 end if;
end$$;
notify pgrst,'reload schema';
commit;
