-- Additive, manual-only courier tickets. Existing orders and print jobs are retained.
begin;
alter table missmaki_guard.print_jobs drop constraint if exists print_jobs_kind_check;
alter table missmaki_guard.print_jobs add constraint print_jobs_kind_check check(kind in ('preorder','gift','receipt','courier'));
alter table missmaki_guard.print_jobs drop constraint if exists courier_manual_only;
alter table missmaki_guard.print_jobs add constraint courier_manual_only check(kind<>'courier' or automatic=false);

create or replace function public.print_payload(p_order uuid,p_kind text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare o public.orders;g missmaki_guard.gifts;
begin
 if not public.is_staff() then raise exception 'Доступ запрещён';end if;
 select * into o from public.orders where id=p_order;
 if not found or o.status<>'accepted' or o.is_test then raise exception 'Печать доступна только принятому заказу';end if;
 if p_kind='receipt' or (p_kind='preorder' and o.timing='preorder') then return jsonb_build_object('kind',p_kind,'order',to_jsonb(o));end if;
 if p_kind='courier' and o.fulfillment='delivery' then
  return jsonb_build_object('kind','courier','order',jsonb_build_object('number',o.number,'fulfillment',o.fulfillment,'area',o.area,'address',o.address,'phone',o.phone,'comment',o.comment,'total',o.total,
   'birthdayGift',coalesce(o.payload->>'birthdayGift','false')='true' or exists(select 1 from jsonb_array_elements(o.items) i where i->>'name' ~* '^(Подарочный ролл(:|$)|РОЛЛ В ПОДАРОК( |$))')));
 end if;
 if p_kind='gift' then
  select * into g from missmaki_guard.gifts where order_id=p_order and deleted_at is null and expires_at>now();
  if found then return jsonb_build_object('kind',p_kind,'number',o.number,'message',g.message,'width',g.width,'height',g.height,'raster',encode(coalesce(g.raster,''::bytea),'base64'));end if;
 end if;
 raise exception 'Подарок удалён или печать недоступна';
end$$;

create or replace function public.print_courier(p_order uuid,p_request uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if not public.is_staff() or p_request is null then raise exception 'Доступ запрещён';end if;
 perform pg_advisory_xact_lock(hashtext(p_order::text));
 if exists(select 1 from missmaki_guard.print_jobs where id=p_request and order_id=p_order and kind='courier') then return p_request;end if;
 perform public.print_payload(p_order,'courier');
 -- One pending ticket per order, plus a short server-side double-tap window.
 select id into result from missmaki_guard.print_jobs where order_id=p_order and kind='courier' and
  (status in ('queued','claimed') or (status in ('sent','unknown') and created_at>now()-interval '5 seconds')) order by created_at desc,id limit 1;
 if result is not null then return result;end if;
 perform missmaki_guard.consume('print-courier-'||auth.uid()::text,120,3600);
 insert into missmaki_guard.print_jobs(id,order_id,kind,automatic,actor) values(p_request,p_order,'courier',false,auth.uid()) returning id into result;
 return result;
end$$;

-- Old cached clients cannot claim a courier job and render a full kitchen ticket.
-- Both public claim APIs share the same lock, journal and acknowledgement protocol.
create or replace function missmaki_guard.claim_print_job(p_device uuid,p_job uuid,p_manual boolean,p_courier boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare j missmaki_guard.print_jobs;token uuid=gen_random_uuid();payload jsonb;
begin
 if not public.is_staff() or p_device is null or p_manual is null then raise exception 'Доступ запрещён';end if;
 if not p_manual and not exists(select 1 from missmaki_guard.print_config where singleton and enabled and device=p_device) then raise exception 'Это не основной печатающий планшет';end if;
 if p_manual and p_job is null then raise exception 'Выберите задание';end if;
 perform pg_advisory_xact_lock(110012);
 perform missmaki_guard.print_cleanup();
 if exists(select 1 from missmaki_guard.print_jobs where status='claimed') then return null;end if;
 select j0.* into j from missmaki_guard.print_jobs j0 join public.orders o on o.id=j0.order_id
  where j0.status='queued' and j0.next_attempt_at<=now() and o.status='accepted' and not o.is_test
  and (p_courier or j0.kind<>'courier') and (p_job is null or j0.id=p_job)
  order by j0.created_at,j0.id for update of j0 skip locked limit 1;
 if not found then return null;end if;
 payload=public.print_payload(j.order_id,j.kind);
 update missmaki_guard.print_jobs set status='claimed',claim=token,device=p_device,actor=auth.uid(),claimed_at=now() where id=j.id;
 return jsonb_build_object('id',j.id,'claim',token,'payload',payload);
end$$;
create or replace function public.print_claim(p_device uuid,p_job uuid default null,p_manual boolean default false) returns jsonb language sql security definer set search_path='' as $$select missmaki_guard.claim_print_job(p_device,p_job,p_manual,false)$$;
create or replace function public.print_claim_v2(p_device uuid,p_job uuid default null,p_manual boolean default false) returns jsonb language sql security definer set search_path='' as $$select missmaki_guard.claim_print_job(p_device,p_job,p_manual,true)$$;
create or replace function public.print_features() returns jsonb language sql stable security definer set search_path='' as $$select jsonb_build_object('version',15,'manualOrder',true,'safeDefer',true,'courier',true,'autoPhoto',coalesce((select auto_photo_approved from missmaki_guard.print_config where singleton),false))$$;
revoke all on function missmaki_guard.claim_print_job(uuid,uuid,boolean,boolean) from public,anon,authenticated;
revoke all on function public.print_courier(uuid,uuid),public.print_claim_v2(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.print_courier(uuid,uuid),public.print_claim_v2(uuid,uuid,boolean) to authenticated;
do $$begin
 if has_function_privilege('anon','public.print_courier(uuid,uuid)','EXECUTE') or has_function_privilege('anon','public.print_claim_v2(uuid,uuid,boolean)','EXECUTE') or has_function_privilege('authenticated','missmaki_guard.claim_print_job(uuid,uuid,boolean,boolean)','EXECUTE') then raise exception '015: permissions self-check failed';end if;
end$$;
notify pgrst,'reload schema';
select jsonb_build_object('installed',true,'migration','015','selfChecks','passed') result;
commit;
