-- Stop new gifts and new print claims. No order/customer deletion or schema rollback.
begin;
update missmaki_guard.print_config set enabled=false where singleton;
update missmaki_guard.print_jobs set status=case when status='claimed' then 'unknown' else 'cancelled' end,reason='Функция отключена владельцем',finished_at=now() where status in ('queued','claimed');
-- Keep expiry cleanup active for remaining private gifts. Already-sent paper cannot be recalled.
commit;
