-- Read-only verification of the deployed holiday policy. No synthetic order.
select (
 exists(select 1 from pg_trigger where tgrelid='public.orders'::regclass
 and tgname='new_year_order_guard' and not tgisinternal and tgenabled in ('O','A')
 and tgfoid='missmaki_guard.new_year_order_guard()'::regprocedure)
 and not exists(select 1 from missmaki_guard.preorder_free_slots('2027-01-01','2026-12-30T09:00:00Z'))
 and not exists(select 1 from missmaki_guard.preorder_free_slots('2027-01-02','2026-12-30T09:00:00Z'))
 and not missmaki_guard.new_year_order_allowed('asap',null,'2026-12-31T21:00:00Z')
 and not missmaki_guard.new_year_order_allowed('asap',null,'2027-01-02T20:59:59Z')
 and not missmaki_guard.new_year_order_allowed('preorder','2027-01-01','2026-12-30T09:00:00Z')
 and not missmaki_guard.new_year_order_allowed('preorder','2027-01-02','2026-12-30T09:00:00Z')
 and missmaki_guard.new_year_order_allowed('asap',null,'2026-12-31T20:59:59Z')
 and missmaki_guard.new_year_order_allowed('asap',null,'2027-01-02T21:00:00Z')
 and missmaki_guard.new_year_order_allowed('preorder','2027-01-03','2027-01-01T10:00:00Z')
)::text ready;
