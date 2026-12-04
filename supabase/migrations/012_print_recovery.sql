-- Additive upgrade over installed 011. No order deletion or status changes.
begin;
alter table missmaki_guard.print_config add column if not exists auto_photo_approved boolean not null default false;
alter table missmaki_guard.print_jobs drop constraint if exists print_jobs_kind_check;
alter table missmaki_guard.print_jobs add constraint print_jobs_kind_check check(kind in ('preorder','gift','receipt'));
alter table missmaki_guard.print_jobs add column if not exists next_attempt_at timestamptz not null default now();
create or replace function public.print_payload(p_order uuid,p_kind text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare o public.orders;g missmaki_guard.gifts;
begin
 if not public.is_staff() then raise exception 'Доступ запрещён';end if;
 select * into o from public.orders where id=p_order;
 if not found or o.status<>'accepted' or o.is_test then raise exception 'Печать доступна только принятому заказу';end if;
 if p_kind='receipt' or (p_kind='preorder' and o.timing='preorder') then return jsonb_build_object('kind',p_kind,'order',to_jsonb(o));end if;
 if p_kind='gift' then
  select * into g from missmaki_guard.gifts where order_id=p_order and deleted_at is null and expires_at>now();
  if found then return jsonb_build_object('kind',p_kind,'number',o.number,'message',g.message,'width',g.width,'height',g.height,'raster',encode(coalesce(g.raster,''::bytea),'base64'));end if;
 end if;
 raise exception 'Подарок удалён или печать недоступна';
end$$;
create or replace function public.print_claim(p_device uuid,p_job uuid default null,p_manual boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
declare j missmaki_guard.print_jobs;token uuid=gen_random_uuid();payload jsonb;
begin
 if not public.is_staff() or p_device is null or p_manual is null then raise exception 'Доступ запрещён';end if;
 if not p_manual and not exists(select 1 from missmaki_guard.print_config where singleton and enabled and device=p_device) then raise exception 'Это не основной печатающий планшет';end if;
 if p_manual and p_job is null then raise exception 'Выберите задание';end if;
 perform pg_advisory_xact_lock(110012);
 perform missmaki_guard.print_cleanup();
 if exists(select 1 from missmaki_guard.print_jobs where status='claimed') then return null;end if;
 select j0.* into j from missmaki_guard.print_jobs j0 join public.orders o on o.id=j0.order_id where j0.status='queued' and j0.next_attempt_at<=now() and o.status='accepted' and not o.is_test and (p_job is null or j0.id=p_job) order by j0.created_at,j0.id for update of j0 skip locked limit 1;
 if not found then return null;end if;
 payload=public.print_payload(j.order_id,j.kind);
 update missmaki_guard.print_jobs set status='claimed',claim=token,device=p_device,actor=auth.uid(),claimed_at=now() where id=j.id;
 return jsonb_build_object('id',j.id,'claim',token,'payload',payload);
end$$;

create or replace function public.print_defer(p_job uuid,p_claim uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_staff() then raise exception 'Доступ запрещён';end if;
 -- Only explicit proof from the native sender that no bytes were attempted permits retry.
 update missmaki_guard.print_jobs set status='queued',claim=null,actor=null,device=null,claimed_at=null,next_attempt_at=now()+interval '30 seconds',reason='Принтер недоступен — повтор через 30 секунд'
 where id=p_job and claim=p_claim and actor=auth.uid() and status in ('claimed','unknown');
end$$;
create or replace function public.print_order(p_order uuid,p_request uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if not public.is_staff() or p_request is null then raise exception 'Доступ запрещён';end if;
 perform pg_advisory_xact_lock(hashtext(p_order::text));
 if exists(select 1 from missmaki_guard.print_jobs where id=p_request and order_id=p_order and kind='receipt') then return p_request;end if;
 perform public.print_payload(p_order,'receipt');
 if exists(select 1 from missmaki_guard.print_jobs where order_id=p_order and kind='receipt' and status in ('queued','claimed')) then raise exception 'Распечатка уже ожидает передачи';end if;
 perform missmaki_guard.consume('print-retry-'||auth.uid()::text,20,3600);
 insert into missmaki_guard.print_jobs(id,order_id,kind,automatic,actor) values(p_request,p_order,'receipt',false,auth.uid()) returning id into result;
 return result;
end$$;
create or replace function public.print_result(p_job uuid,p_claim uuid,p_status text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_staff() or p_status not in ('sent','unknown') or p_status is null then raise exception 'Доступ запрещён';end if;
 update missmaki_guard.print_jobs set status=p_status,finished_at=now(),reason=case when p_status='sent' then 'Данные переданы, физическая печать не подтверждена' else 'Результат неизвестен — проверьте принтер перед повтором' end where id=p_job and claim=p_claim and actor=auth.uid() and status in ('claimed','unknown');
 -- Idempotent late acknowledgement records transfer only, never physical paper completion.
end$$;
create or replace function public.print_approve_photo() returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.staff where user_id=auth.uid() and role='admin') then raise exception 'Только администратор';end if;
 update missmaki_guard.print_config set auto_photo_approved=true where singleton;
end$$;
revoke all on function public.print_approve_photo() from public,anon,authenticated;
grant execute on function public.print_approve_photo() to authenticated;
create or replace function public.print_outstanding(p_device uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not public.is_staff() or not exists(select 1 from missmaki_guard.print_config where singleton and enabled and device=p_device) then raise exception 'Доступ запрещён';end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'claim',claim)),'[]') from (select j.id,j.claim from missmaki_guard.print_jobs j join public.orders o on o.id=j.order_id where j.device=p_device and j.actor=auth.uid() and j.claim is not null and (j.status='unknown' or j.status='claimed' and j.claimed_at<now()-interval '2 minutes') and o.status='accepted' and not o.is_test order by j.created_at limit 10) q);
end$$;
revoke all on function public.print_outstanding(uuid) from public,anon,authenticated;
grant execute on function public.print_outstanding(uuid) to authenticated;
create or replace function public.print_features() returns jsonb language sql stable security definer set search_path='' as $$select jsonb_build_object('version',12,'manualOrder',true,'safeDefer',true,'autoPhoto',coalesce((select auto_photo_approved from missmaki_guard.print_config where singleton),false))$$;
revoke all on function public.print_defer(uuid,uuid),public.print_order(uuid,uuid),public.print_features() from public,anon,authenticated;
grant execute on function public.print_defer(uuid,uuid),public.print_order(uuid,uuid) to authenticated;
grant execute on function public.print_features() to anon,authenticated;
notify pgrst,'reload schema';
do $$begin if has_function_privilege('anon','public.print_order(uuid,uuid)','EXECUTE') or has_function_privilege('anon','public.print_defer(uuid,uuid)','EXECUTE') then raise exception '012: selfChecks failed';end if;end$$;
select jsonb_build_object('installed',true,'migration','012','selfChecks','passed') result;
commit;
