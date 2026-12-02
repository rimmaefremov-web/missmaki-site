-- Existing MissMaki database only. No order/user inserts, sequence changes or test notifications.
begin;
do $$
declare typ text;phone_att smallint;
begin
 if to_regprocedure('public.checkout_capabilities()') is null then raise exception '010: сначала требуется установленная миграция 009';end if;
 select format_type(atttypid,atttypmod),attnum into typ,phone_att from pg_attribute where attrelid='public.orders'::regclass and attname='phone' and not attisdropped;
 if typ is distinct from 'text' then raise exception '010: неожиданный тип orders.phone — %. Установка отменена',typ;end if;
 if exists(select 1 from pg_constraint where conrelid='public.orders'::regclass and contype='c' and phone_att=any(conkey)) then raise exception '010: найдено отдельное CHECK-ограничение телефона; требуется проверка, данные не изменены';end if;
end $$;
create or replace function missmaki_guard.phone_is_valid(p_phone text,p_required boolean) returns boolean language sql immutable set search_path='' as $phone$
 select (not coalesce(p_required,true) and btrim(coalesce(p_phone,''),E' \t\n\r\f'||chr(11)||U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')='')
 or length(regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'))>=10
$phone$;
revoke all on function missmaki_guard.phone_is_valid(text,boolean) from public,anon,authenticated;
-- Replace only known phone/name validation; keep the installed order workflow intact.
do $public_patch$
declare definition text;
begin
 definition=pg_get_functiondef('public.create_order(uuid,jsonb)'::regprocedure);
 if position('missmaki_guard.phone_is_valid' in definition)>0 then return;end if;
 if position($old$ -- Pickup contacts are optional; if provided they retain the original size/phone checks.
 if length(coalesce(p->>'comment',''))>1000 then raise exception 'Проверьте имя, телефон и комментарий'; end if;
 if p->>'fulfillment'='pickup' then
  if length(trim(coalesce(p->>'name','')))>100 or (trim(coalesce(p->>'phone',''))<>'' and (length(trim(p->>'phone')) not between 10 and 50 or trim(p->>'phone')!~'^\+?[0-9 ()-]+$')) then raise exception 'Проверьте имя, телефон и комментарий';end if;
 else
  if length(trim(coalesce(p->>'name',''))) not between 1 and 100 or trim(coalesce(p->>'phone',''))='' or length(coalesce(p->>'phone','')) not between 10 and 50 or (p->>'phone')!~'^\+?[0-9 ()-]+$' then raise exception 'Проверьте имя, телефон и комментарий';end if;
 end if;
$old$ in definition)=0 then raise exception '010: неизвестная версия create_order, установка отменена';end if;
 execute replace(definition,$old$ -- Pickup contacts are optional; if provided they retain the original size/phone checks.
 if length(coalesce(p->>'comment',''))>1000 then raise exception 'Проверьте имя, телефон и комментарий'; end if;
 if p->>'fulfillment'='pickup' then
  if length(trim(coalesce(p->>'name','')))>100 or (trim(coalesce(p->>'phone',''))<>'' and (length(trim(p->>'phone')) not between 10 and 50 or trim(p->>'phone')!~'^\+?[0-9 ()-]+$')) then raise exception 'Проверьте имя, телефон и комментарий';end if;
 else
  if length(trim(coalesce(p->>'name',''))) not between 1 and 100 or trim(coalesce(p->>'phone',''))='' or length(coalesce(p->>'phone','')) not between 10 and 50 or (p->>'phone')!~'^\+?[0-9 ()-]+$' then raise exception 'Проверьте имя, телефон и комментарий';end if;
 end if;
$old$,$new$ -- Preserve name/comment rules; phone accepts any formatting, without changing digits.
 if length(coalesce(p->>'comment',''))>1000 then raise exception 'Проверьте имя, телефон и комментарий'; end if;
 if p->>'fulfillment'='pickup' then
  if length(trim(coalesce(p->>'name','')))>100 then raise exception 'Проверьте имя';end if;
 else
  if length(trim(coalesce(p->>'name',''))) not between 1 and 100 then raise exception 'Проверьте имя';end if;
 end if;
 if not missmaki_guard.phone_is_valid(p->>'phone',p->>'fulfillment' is distinct from 'pickup') then raise exception 'Пожалуйста, введите не менее 10 цифр номера телефона';end if;
$new$);
end $public_patch$;
revoke all on function public.create_order(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.create_order(uuid,jsonb) to authenticated;

do $patch$
declare f regprocedure=to_regprocedure('missmaki_private.create_order(uuid,boolean,uuid,jsonb)');definition text;old_check text;
begin
 if f is null then return;end if;
 definition=pg_get_functiondef(f);
 if position('missmaki_guard.phone_is_valid' in definition)>0 then return;end if;
 old_check=$old$ if length(trim(coalesce(p->>'name',''))) not between 1 and 100 or length(coalesce(p->>'phone','')) not between 10 and 50 or (p->>'phone')!~'^\+?[0-9 ()-]+$' or length(coalesce(p->>'comment',''))>1000 then raise exception 'Проверьте имя, телефон и комментарий'; end if;$old$;
 if position(old_check in definition)=0 then raise exception '010: неизвестная версия резервной функции, установка отменена';end if;
 definition=replace(definition,old_check,$new$ -- Preserve name/comment rules; phone accepts any formatting, without changing digits.
 if length(coalesce(p->>'comment',''))>1000 then raise exception 'Проверьте имя, телефон и комментарий'; end if;
 if p->>'fulfillment'='pickup' then
  if length(trim(coalesce(p->>'name','')))>100 then raise exception 'Проверьте имя';end if;
 else
  if length(trim(coalesce(p->>'name',''))) not between 1 and 100 then raise exception 'Проверьте имя';end if;
 end if;
 if not missmaki_guard.phone_is_valid(p->>'phone',p->>'fulfillment' is distinct from 'pickup') then raise exception 'Пожалуйста, введите не менее 10 цифр номера телефона';end if;$new$);
 if position($needle$p->>'name',p->>'phone',case when p->>'fulfillment'$needle$ in definition)=0 then raise exception '010: неизвестная запись контактов в резервной функции';end if;
 definition=replace(definition,$needle$p->>'name',p->>'phone',case when p->>'fulfillment'$needle$,$replacement$coalesce(p->>'name',''),coalesce(p->>'phone',''),case when p->>'fulfillment'$replacement$);
 execute definition;
end $patch$;
create or replace function public.phone_policy() returns jsonb language sql immutable set search_path='' as $$select jsonb_build_object('version',10,'minDigits',10,'pickupPhoneOptional',true,'preservesDigits',true)$$;
revoke all on function public.phone_policy() from public,anon,authenticated;
grant execute on function public.phone_policy() to anon,authenticated;
-- Pure checks only: no fake orders or Auth users, even inside rollback blocks.
do $$
begin
 if not missmaki_guard.phone_is_valid('+7 (000) 000-00-00',true)
 or not missmaki_guard.phone_is_valid('8 000 000-00-00',true)
 or not missmaki_guard.phone_is_valid('0000000000',true)
 or not missmaki_guard.phone_is_valid(U&'+7\00A0000\202F000\201100\201100',true)
 or not missmaki_guard.phone_is_valid(repeat(' ',100)||'0000000000',true)
 or not missmaki_guard.phone_is_valid(null,false)
 or not missmaki_guard.phone_is_valid(U&'\00A0\202F',false)
 or missmaki_guard.phone_is_valid('123456789',true)
 or missmaki_guard.phone_is_valid('123456789',false)
 or missmaki_guard.phone_is_valid('----------',true)
 or missmaki_guard.phone_is_valid('',true) then raise exception '010: selfChecks failed, установка отменена';end if;
 if position('missmaki_guard.phone_is_valid' in pg_get_functiondef('public.create_order(uuid,jsonb)'::regprocedure))=0 then raise exception '010: проверка не подключена к create_order';end if;
end $$;
notify pgrst,'reload schema';
select jsonb_build_object('installed',true,'migration','010','selfChecks','passed','minDigits',10,'pickupPhoneOptional',true) as result;
commit;
