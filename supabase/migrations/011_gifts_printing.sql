-- PREPARED ONLY. Existing database after 010. Feature OFF; no backfill/order creation.
begin;
do $$begin if public.phone_policy()->>'version'<>'10' then raise exception 'Требуется миграция 010';end if;end$$;
create table if not exists missmaki_guard.print_config(singleton boolean primary key default true check(singleton),enabled boolean not null default false,device uuid);
alter table missmaki_guard.print_config add column if not exists last_cleanup timestamptz;
insert into missmaki_guard.print_config(singleton) values(true) on conflict do nothing;
create table if not exists missmaki_guard.gifts(
 order_id uuid primary key references public.orders(id) on delete cascade,
 fingerprint text not null,message text not null check(char_length(message)<=200),
 width integer not null check(width between 0 and 576),height integer not null check(height between 0 and 1536),raster bytea,
 expires_at timestamptz not null,deleted_at timestamptz,
 check((raster is null and width=0 and height=0) or (width>0 and height>0 and octet_length(raster)=((width+7)/8)*height))
);
alter table missmaki_guard.gifts add column if not exists has_photo boolean not null default false;
alter table missmaki_guard.gifts add column if not exists has_message boolean not null default false;
alter table missmaki_guard.gifts add column if not exists packed_at timestamptz;
alter table missmaki_guard.gifts add column if not exists packed_by uuid;
update missmaki_guard.gifts set has_photo=raster is not null,has_message=message<>'' where deleted_at is null;
create table if not exists missmaki_guard.print_jobs(
 id uuid primary key default gen_random_uuid(),order_id uuid not null references public.orders(id) on delete cascade,
 kind text not null check(kind in ('preorder','gift')),automatic boolean not null default true,
 status text not null default 'queued' check(status in ('queued','claimed','sent','unknown','cancelled')),
 created_at timestamptz not null default now(),claimed_at timestamptz,finished_at timestamptz,
 device uuid,actor uuid,claim uuid,reason text, retry_of uuid references missmaki_guard.print_jobs(id)
);
create unique index if not exists one_automatic_print on missmaki_guard.print_jobs(order_id,kind) where automatic;
create index if not exists print_jobs_order on missmaki_guard.print_jobs(order_id,created_at desc);
create index if not exists print_jobs_queue on missmaki_guard.print_jobs(status,created_at);
create index if not exists gifts_expiry on missmaki_guard.gifts(expires_at) where deleted_at is null;
alter table missmaki_guard.gifts enable row level security;
alter table missmaki_guard.print_jobs enable row level security;
alter table missmaki_guard.print_config enable row level security;
revoke all on missmaki_guard.gifts,missmaki_guard.print_jobs,missmaki_guard.print_config from public,anon,authenticated;

create or replace function public.gift_capabilities() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('version',11,'enabled',enabled and coalesce(last_cleanup>now()-interval '30 minutes',false) and pg_database_size(current_database())<94371840,'printingEnabled',enabled,'storageAvailable',pg_database_size(current_database())<94371840,'cleanupConfirmed',coalesce(last_cleanup>now()-interval '30 minutes',false),'maxMessage',200,'maxWidth',576,'maxHeight',1536,'maxBytes',110592) from missmaki_guard.print_config where singleton
$$;
create or replace function public.print_setup(p_device uuid,p_enabled boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.staff where user_id=auth.uid() and role='admin') then raise exception 'Только администратор';end if;
 if p_enabled and to_regprocedure('cron.schedule(text,text,text)') is null then raise exception 'Сначала настройте плановую очистку подарков';end if;
 if p_enabled and not exists(select 1 from missmaki_guard.print_config where singleton and last_cleanup>now()-interval '30 minutes') then raise exception 'Плановая очистка ещё не подтверждена. Подождите до 15 минут после установки';end if;
 if p_enabled is null or (p_enabled and p_device is null) then raise exception 'Выберите печатающий планшет';end if;
 update missmaki_guard.print_config set enabled=p_enabled,device=p_device where singleton;
end$$;

create or replace function public.create_order_with_gift(p_request uuid,p jsonb,p_gift jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;oid uuid;msg text;w integer;h integer;b bytea;fp text;existing text;expiry timestamptz;
begin
 if auth.uid() is null then raise exception 'Войдите в гостевую сессию';end if;
 -- A page reload may lose the in-memory photo. Resume an EXISTING own order only;
 -- a null gift must never create a new order or silently drop its promised gift.
 if p_gift is null or p_gift='null'::jsonb then
  select id into oid from public.orders where customer_id=auth.uid() and request_id=p_request;
  if oid is not null and exists(select 1 from missmaki_guard.gifts where order_id=oid) then return public.create_order(p_request,p);end if;
  raise exception 'Предыдущая отправка ещё не подтверждена. Добавьте то же фото и послание заново; новый заказ без подарка не создан';
 end if;
 if not exists(select 1 from missmaki_guard.print_config where singleton and enabled and last_cleanup>now()-interval '30 minutes') then raise exception 'Подарки временно недоступны. Уберите подарок или попробуйте позже';end if;
 if pg_database_size(current_database())>=94371840 then raise exception 'Подарки временно недоступны. Уберите подарок — обычный заказ можно отправить';end if;
 if jsonb_typeof(p_gift) is distinct from 'object' or octet_length(p_gift::text)>152000 then raise exception 'Подарок слишком большой';end if;
 if jsonb_typeof(p_gift->'message') is distinct from 'string' then raise exception 'Проверьте послание';end if;
 msg=p_gift->>'message';if char_length(msg)>200 then raise exception 'Послание — не более 200 символов';end if;
 w=coalesce((p_gift->>'width')::integer,0);h=coalesce((p_gift->>'height')::integer,0);
 if w<0 or w>576 or h<0 or h>1536 then raise exception 'Размер фотографии превышен';end if;
 if coalesce(p_gift->>'raster','')<>'' then
  if length(p_gift->>'raster')>147456 then raise exception 'Фотография слишком большая';end if;
  b=decode(p_gift->>'raster','base64');
  if w=0 or h=0 or octet_length(b)<>((w+7)/8)*h then raise exception 'Повреждена фотография';end if;
 elsif w<>0 or h<>0 then raise exception 'Повреждена фотография';end if;
 if b is null and btrim(msg)='' then raise exception 'Добавьте фотографию или послание';end if;
 fp=encode(sha256(convert_to(jsonb_build_object('message',msg,'width',w,'height',h,'raster',encode(coalesce(b,''::bytea),'base64'))::text,'UTF8')),'hex');
 -- Serialize bounded ephemeral storage. Existing order budgets still run inside create_order.
 perform pg_advisory_xact_lock(110011);
 select id into oid from public.orders where customer_id=auth.uid() and request_id=p_request;
 if oid is not null then
  select fingerprint into existing from missmaki_guard.gifts where order_id=oid;
  if existing is distinct from fp then raise exception 'Состав подарка изменён. Обновите оформление';end if;
  return public.create_order(p_request,p);
 end if;
 result=public.create_order(p_request,p);oid=(result->>'id')::uuid;
 select fingerprint into existing from missmaki_guard.gifts where order_id=oid;
 if found then
  if existing is distinct from fp then raise exception 'Состав подарка изменён. Проверьте предыдущий заказ';end if;
  return result;
 end if;
 if (select coalesce(sum(octet_length(raster)),0) from missmaki_guard.gifts)>8388608-coalesce(octet_length(b),0) then raise exception 'Память подарков заполнена. Уберите подарок и отправьте заказ';end if;

 select greatest(now()+interval '24 hours',coalesce((requested_date::text||' 23:59:59 Europe/Moscow')::timestamptz,now())+interval '24 hours') into expiry from public.orders where id=oid;
 insert into missmaki_guard.gifts(order_id,fingerprint,message,width,height,raster,expires_at,deleted_at,has_photo,has_message) values(oid,fp,msg,w,h,b,expiry,null,b is not null,msg<>'');
 return result;
end$$;

create or replace function missmaki_guard.print_cleanup() returns void language plpgsql security definer set search_path='' as $$
begin
 update missmaki_guard.gifts set raster=null,width=0,height=0,message='',deleted_at=now() where deleted_at is null and expires_at<=now();
 update missmaki_guard.print_jobs set status='unknown',reason='Связь с печатающим устройством потеряна',finished_at=now() where status='claimed' and claimed_at<now()-interval '2 minutes';
 update missmaki_guard.print_jobs j set status='cancelled',reason='Подарок удалён',finished_at=now() where j.kind='gift' and j.status='queued' and exists(select 1 from missmaki_guard.gifts g where g.order_id=j.order_id and g.deleted_at is not null);
end$$;
create or replace function missmaki_guard.cron_cleanup() returns void language plpgsql security definer set search_path='' as $$
begin
 perform missmaki_guard.print_cleanup();
 update missmaki_guard.print_config set last_cleanup=now() where singleton;
end$$;
create or replace function missmaki_guard.order_print_transition() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='new' or new.is_test then
  update missmaki_guard.print_jobs set status=case when status='claimed' then 'unknown' else 'cancelled' end,reason='Заказ возвращён в новые',finished_at=now() where order_id=new.id and status in ('queued','claimed');
 end if;
 if new.status in ('completed','rejected') then
  update missmaki_guard.gifts set raster=null,width=0,height=0,message='',deleted_at=now() where order_id=new.id and deleted_at is null;
  update missmaki_guard.print_jobs set status=case when status='claimed' then 'unknown' else 'cancelled' end,reason='Заказ закрыт',finished_at=now() where order_id=new.id and status in ('queued','claimed');
 end if;
 if new.status='accepted' and old.status is distinct from 'accepted' and not new.is_test and (select enabled from missmaki_guard.print_config where singleton) then
  if new.timing='preorder' then insert into missmaki_guard.print_jobs(order_id,kind) values(new.id,'preorder') on conflict do nothing;end if;
  if exists(select 1 from missmaki_guard.gifts where order_id=new.id and deleted_at is null and expires_at>now()) then insert into missmaki_guard.print_jobs(order_id,kind) values(new.id,'gift') on conflict do nothing;end if;
 end if;
 return new;
end$$;
drop trigger if exists order_print_transition on public.orders;
create trigger order_print_transition after update of status,is_test on public.orders for each row execute function missmaki_guard.order_print_transition();

create or replace function public.print_overview(p_orders uuid[]) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not public.is_staff() then raise exception 'Доступ запрещён';end if;
 if cardinality(p_orders)>500 then raise exception 'Слишком много заказов';end if;
 perform missmaki_guard.print_cleanup();
 return jsonb_build_object('gifts',(select coalesce(jsonb_agg(jsonb_build_object('order_id',order_id,'photo',has_photo,'message',has_message,'packed',packed_at is not null,'deleted',deleted_at is not null)), '[]') from missmaki_guard.gifts where order_id=any(p_orders)),
 'jobs',(select coalesce(jsonb_agg(to_jsonb(j)-'claim'-'actor'-'device'),'[]') from missmaki_guard.print_jobs j where order_id=any(p_orders)));
end$$;
-- Packing is a separate staff action, never an acknowledgement of physical printing.
create or replace function public.gift_set_packed(p_order uuid,p_packed boolean) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not public.is_staff() then raise exception 'Доступ запрещён';end if;
 if p_packed is null then raise exception 'Выберите отметку упаковки';end if;
 perform 1 from public.orders where id=p_order and status='accepted' for update;
 if not found then raise exception 'Отметка доступна только принятому заказу';end if;
 update missmaki_guard.gifts set packed_at=case when p_packed then coalesce(packed_at,now()) else null end,
 packed_by=case when p_packed then coalesce(packed_by,auth.uid()) else null end where order_id=p_order;
 if not found then raise exception 'К заказу не добавлен подарок';end if;
 return p_packed;
end$$;
revoke all on function public.gift_set_packed(uuid,boolean) from public,anon,authenticated;
grant execute on function public.gift_set_packed(uuid,boolean) to authenticated;
create or replace function public.print_payload(p_order uuid,p_kind text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare o public.orders;g missmaki_guard.gifts;
begin
 if not public.is_staff() then raise exception 'Доступ запрещён';end if;
 select * into o from public.orders where id=p_order;
 if not found or o.status<>'accepted' or o.is_test then raise exception 'Печать доступна только принятому заказу';end if;
 if p_kind='preorder' and o.timing='preorder' then return jsonb_build_object('kind',p_kind,'order',to_jsonb(o));end if;
 if p_kind='gift' then
  select * into g from missmaki_guard.gifts where order_id=p_order and deleted_at is null and expires_at>now();
  if found then return jsonb_build_object('kind',p_kind,'number',o.number,'message',g.message,'width',g.width,'height',g.height,'raster',encode(coalesce(g.raster,''::bytea),'base64'));end if;
 end if;
 raise exception 'Подарок удалён или печать недоступна';
end$$;
create or replace function public.gift_preview(p_order uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare g missmaki_guard.gifts;
begin
 if not public.is_staff() then raise exception 'Доступ запрещён';end if;
 select * into g from missmaki_guard.gifts where order_id=p_order and deleted_at is null and expires_at>now();
 if not found then raise exception 'Подарок удалён';end if;
 return jsonb_build_object('number',(select number from public.orders where id=p_order),'message',g.message,'width',g.width,'height',g.height,'raster',encode(coalesce(g.raster,''::bytea),'base64'));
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
 select j0.* into j from missmaki_guard.print_jobs j0 join public.orders o on o.id=j0.order_id where j0.status='queued' and o.status='accepted' and not o.is_test and (p_job is null or j0.id=p_job) order by j0.created_at,j0.id for update of j0 skip locked limit 1;
 if not found then return null;end if;
 payload=public.print_payload(j.order_id,j.kind);
 update missmaki_guard.print_jobs set status='claimed',claim=token,device=p_device,actor=auth.uid(),claimed_at=now() where id=j.id;
 return jsonb_build_object('id',j.id,'claim',token,'payload',payload);
end$$;
create or replace function public.print_result(p_job uuid,p_claim uuid,p_status text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_staff() or p_status not in ('sent','unknown') or p_status is null then raise exception 'Доступ запрещён';end if;
 update missmaki_guard.print_jobs set status=p_status,finished_at=now(),reason=case when p_status='sent' then 'Данные переданы, физическая печать не подтверждена' else 'Результат неизвестен — проверьте принтер перед повтором' end where id=p_job and claim=p_claim and actor=auth.uid() and status='claimed';
 -- Idempotent acknowledgement; unknown can never be silently changed into success.
end$$;
create or replace function public.print_retry(p_order uuid,p_kind text) returns uuid language plpgsql security definer set search_path='' as $$
declare last_job missmaki_guard.print_jobs;result uuid;
begin
 if not public.is_staff() then raise exception 'Доступ запрещён';end if;
 perform pg_advisory_xact_lock(hashtext(p_order::text));
 perform public.print_payload(p_order,p_kind);
 select * into last_job from missmaki_guard.print_jobs where order_id=p_order and kind=p_kind order by created_at desc,id desc limit 1;
 if last_job.status in ('queued','claimed') then raise exception 'Задание уже ожидает печати';end if;
 perform missmaki_guard.consume('print-retry-'||auth.uid()::text,20,3600);
 insert into missmaki_guard.print_jobs(order_id,kind,automatic,actor,retry_of) values(p_order,p_kind,false,auth.uid(),last_job.id) returning id into result;
 return result;
end$$;
revoke all on function missmaki_guard.print_cleanup(),missmaki_guard.cron_cleanup(),missmaki_guard.order_print_transition() from public,anon,authenticated;
revoke all on function public.gift_capabilities(),public.gift_preview(uuid),public.print_setup(uuid,boolean),public.create_order_with_gift(uuid,jsonb,jsonb),public.print_overview(uuid[]),public.print_payload(uuid,text),public.print_claim(uuid,uuid,boolean),public.print_result(uuid,uuid,text),public.print_retry(uuid,text) from public,anon,authenticated;
grant execute on function public.gift_capabilities() to anon,authenticated;
grant execute on function public.gift_preview(uuid),public.print_setup(uuid,boolean),public.create_order_with_gift(uuid,jsonb,jsonb),public.print_overview(uuid[]),public.print_payload(uuid,text),public.print_claim(uuid,uuid,boolean),public.print_result(uuid,uuid,text),public.print_retry(uuid,text) to authenticated;
-- TatNet Free has a platform scheduler, not pg_cron. Installation must verify it.
do $$begin
 if to_regprocedure('cron.schedule(text,text,text)') is not null then
  perform cron.schedule('missmaki-gift-expiry','*/15 * * * *','select missmaki_guard.cron_cleanup()');
 end if;
end$$;
do $$begin
 if has_table_privilege('authenticated','missmaki_guard.gifts','SELECT') or has_table_privilege('anon','missmaki_guard.gifts','INSERT') or has_function_privilege('anon','public.gift_preview(uuid)','EXECUTE') or has_function_privilege('anon','public.gift_set_packed(uuid,boolean)','EXECUTE') then raise exception '011: selfChecks failed — права доступа';end if;
end$$;
notify pgrst,'reload schema';
select jsonb_build_object('installed',true,'migration','011','selfChecks','passed','enabled',(select enabled from missmaki_guard.print_config where singleton),'databaseBytes',pg_database_size(current_database()),'cleanupScheduler',to_regprocedure('cron.schedule(text,text,text)') is not null) as result;
commit;
