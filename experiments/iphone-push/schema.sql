-- Additive, disabled by default; deployment requires owner permission and verified backup.
begin;
create schema if not exists mm_push;
revoke all on schema mm_push from public,anon,authenticated;
create table if not exists mm_push.config(singleton boolean primary key default true check(singleton),enabled boolean not null default false,public_key text);
insert into mm_push.config(singleton) values(true) on conflict do nothing;
create table if not exists mm_push.devices(
 id uuid primary key default gen_random_uuid(), owner uuid not null references public.staff(user_id) on delete cascade,
 endpoint text not null unique, subscription jsonb not null, enrolled_at timestamptz not null default now(), test_at timestamptz);
create table if not exists mm_push.deliveries(
 id uuid primary key default gen_random_uuid(), device_id uuid not null references mm_push.devices(id) on delete cascade,
 event_key text not null, claimed_at timestamptz not null default now(), result text not null default 'claimed', unique(device_id,event_key));
revoke all on all tables in schema mm_push from public,anon,authenticated;
create or replace function mm_push.admin() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.staff where user_id=auth.uid() and role='admin')
$$;
create or replace function public.mm_push_config() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not mm_push.admin() then return jsonb_build_object('enabled',false); end if;
 return (select jsonb_build_object('enabled',enabled,'key',case when enabled then public_key end) from mm_push.config where singleton);
end $$;
create or replace function public.mm_push_enroll(p_subscription jsonb) returns boolean language plpgsql security definer set search_path='' as $$
declare ep text:=p_subscription->>'endpoint';
begin
 if not mm_push.admin() or not exists(select 1 from mm_push.config where singleton and enabled and public_key is not null) then raise exception 'Уведомления недоступны'; end if;
 -- Restrict destination to Apple iPhone Web Push (no arbitrary URL / SSRF).
 if ep is null or ep !~ '^https://web[.]push[.]apple[.]com/[A-Za-z0-9._~%/-]+$' or length(ep)>2048
 or coalesce(p_subscription#>>'{keys,p256dh}','') !~ '^[A-Za-z0-9_-]{80,90}$'
 or coalesce(p_subscription#>>'{keys,auth}','') !~ '^[A-Za-z0-9_-]{20,26}$'
 or pg_column_size(p_subscription)>4096 then raise exception 'Некорректная подписка iPhone'; end if;
 insert into mm_push.devices(owner,endpoint,subscription) values(auth.uid(),ep,p_subscription)
 on conflict(endpoint) do update set subscription=excluded.subscription where mm_push.devices.owner=auth.uid();
 if not found then raise exception 'Подписка уже принадлежит другой учётной записи';end if;
 return true;
end $$;
create or replace function public.mm_push_disable(p_endpoint text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 delete from mm_push.devices where endpoint=p_endpoint and owner=auth.uid();
 return true;
end $$;
create or replace function public.mm_push_test(p_endpoint text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not mm_push.admin() or not exists(select 1 from mm_push.config where enabled) then raise exception 'Уведомления недоступны';end if;
 update mm_push.devices set test_at=clock_timestamp() where endpoint=p_endpoint and owner=auth.uid() and (test_at is null or test_at<now()-interval '1 minute');
 if not found then raise exception 'Подключите уведомления или подождите минуту';end if;
 return true;
end $$;
-- One claim per device+event. A failed/ambiguous network send is not repeated automatically.
-- A test creates only a notification event, never an order.
create or replace function public.mm_push_claim() returns jsonb language sql security definer set search_path='' as $$
 with candidates as (
 select d.id device_id, 'order:'||o.id||':new' event_key, 'new' kind,o.number,o.total,o.fulfillment,o.created_at
 from mm_push.devices d join public.staff s on s.user_id=d.owner and s.role='admin' join public.orders o on o.created_at>=d.enrolled_at
 where not o.is_test and o.created_at>=now()-interval '15 minutes'
 union all
 select d.id, 'order:'||o.id||':reminder','reminder',o.number,o.total,o.fulfillment,o.created_at
 from mm_push.devices d join public.staff s on s.user_id=d.owner and s.role='admin' join public.orders o on o.created_at>=d.enrolled_at
 where not o.is_test and o.status='new' and o.created_at<=now()-interval '2 minutes' and o.created_at>=now()-interval '15 minutes'
 union all
 select d.id, 'test:'||d.test_at::text,'test',null::bigint,null::integer,null::text,d.test_at
 from mm_push.devices d join public.staff s on s.user_id=d.owner and s.role='admin'
 where d.test_at>=now()-interval '5 minutes'
 ), pending as (
 select c.* from candidates c where exists(select 1 from mm_push.config where enabled)
 and not exists(select 1 from mm_push.deliveries a where a.device_id=c.device_id and a.event_key=c.event_key)
 order by c.created_at,c.device_id,c.event_key limit 50
 ), claimed as (
 insert into mm_push.deliveries(device_id,event_key) select device_id,event_key from pending
 on conflict(device_id,event_key) do nothing returning id,device_id,event_key
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'device',a.device_id,'event',a.event_key,'kind',p.kind,'number',p.number,'total',p.total,'fulfillment',p.fulfillment,'subscription',d.subscription)),'[]'::jsonb)
 from claimed a join pending p using(device_id,event_key) join mm_push.devices d on d.id=a.device_id
$$;
create or replace function public.mm_push_can_send(p_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from mm_push.deliveries a join mm_push.devices d on d.id=a.device_id join public.staff s on s.user_id=d.owner and s.role='admin' where a.id=p_id and a.result='claimed' and exists(select 1 from mm_push.config where enabled) and (a.event_key like 'test:%' or exists(select 1 from public.orders o where not o.is_test and (a.event_key='order:'||o.id||':new' or (a.event_key='order:'||o.id||':reminder' and o.status='new')))))
$$;
create or replace function public.mm_push_result(p_id uuid,p_result text) returns void language plpgsql security definer set search_path='' as $$
begin
 if p_result not in ('sent','expired','failed','skipped') then raise exception 'Invalid result';end if;
 if p_result='expired' then delete from mm_push.devices where id=(select device_id from mm_push.deliveries where id=p_id and result='claimed');
 else update mm_push.deliveries set result=p_result where id=p_id and result='claimed';end if;
end $$;
revoke all on function mm_push.admin(), public.mm_push_config(),public.mm_push_enroll(jsonb),public.mm_push_disable(text),public.mm_push_test(text),public.mm_push_claim(),public.mm_push_can_send(uuid),public.mm_push_result(uuid,text) from public,anon,authenticated;
grant execute on function public.mm_push_config(),public.mm_push_enroll(jsonb),public.mm_push_disable(text),public.mm_push_test(text) to authenticated;
grant execute on function public.mm_push_claim(),public.mm_push_can_send(uuid),public.mm_push_result(uuid,text) to service_role;
create table if not exists mm_push.worker(
 singleton boolean primary key default true check(singleton), token text not null, private_key text not null, public_key text not null, heartbeat timestamptz, installed boolean not null default false);
alter table mm_push.worker enable row level security;
revoke all on mm_push.worker from public,anon,authenticated;
create or replace function public.mm_push_worker(p_token text) returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object('private_key',private_key,'public_key',public_key) from mm_push.worker where singleton and token=p_token
$$;
create or replace function public.mm_push_heartbeat(p_token text) returns void language sql security definer set search_path='' as $$
 update mm_push.worker set heartbeat=clock_timestamp() where singleton and token=p_token
$$;
revoke all on function public.mm_push_worker(text),public.mm_push_heartbeat(text) from public,anon,authenticated;
grant execute on function public.mm_push_worker(text),public.mm_push_heartbeat(text) to service_role;
notify pgrst,'reload schema';
commit;