#!/usr/bin/env python3
"""Explicit recovery of MISSING business rows only; decrypt exclusively inside TatNet."""
import argparse,base64,os,re,sys
from run import Admin,CFG,Failure,http,storage_headers,literal

def recovery_sql(cipher,private,schema):
 return """do $recover$
 declare d jsonb;t record;
 begin
  set local lock_timeout='5s';
  perform pg_advisory_xact_lock(110013);
  d=(%s.pgp_pub_decrypt(decode(%s,'base64'),%s.dearmor(%s)))::jsonb;
  if d->>'format'<>'missmaki-business' or d->>'project'<>%s or (d->>'version')::integer<>1 then raise exception 'Wrong backup identity';end if;
  if jsonb_typeof(d->'orders') is distinct from 'array' or jsonb_typeof(d->'reviews') is distinct from 'array' or jsonb_typeof(d->'audit') is distinct from 'array' then raise exception 'Invalid backup';end if;
  if exists(select 1 from jsonb_array_elements(d->'orders') o where not exists(select 1 from auth.users u where u.id=(o->>'customer_id')::uuid)) or exists(select 1 from jsonb_array_elements(d->'reviews') r where not exists(select 1 from auth.users u where u.id=(r->>'customer_id')::uuid)) then raise exception 'Restore Auth users through provider before business recovery';end if;
  lock table public.orders,public.reviews,public.audit in share row exclusive mode;
  create temporary table mm_restore_triggers on commit drop as select tgrelid::regclass rel,tgname,tgenabled from pg_trigger where tgrelid in ('public.orders'::regclass,'public.reviews'::regclass) and not tgisinternal and tgenabled in ('O','A');
  for t in select * from mm_restore_triggers loop execute format('alter table %%s disable trigger %%I',t.rel,t.tgname);end loop;
  insert into public.orders overriding system value select * from jsonb_populate_recordset(null::public.orders,d->'orders') on conflict(id) do nothing;
  insert into public.reviews select * from jsonb_populate_recordset(null::public.reviews,d->'reviews') on conflict(id) do nothing;
  insert into public.audit overriding system value select * from jsonb_populate_recordset(null::public.audit,d->'audit') on conflict(id) do nothing;
  for t in select * from mm_restore_triggers loop execute format('alter table %%s enable %%s trigger %%I',t.rel,case when t.tgenabled='A' then 'always' else '' end,t.tgname);end loop;
  update missmaki_guard.pickup_counter set issued=(d->'pickupCounter'->>'issued')::bigint,last_value=(d->'pickupCounter'->>'lastValue')::integer where singleton and issued<(d->'pickupCounter'->>'issued')::bigint;
  perform setval(pg_get_serial_sequence('public.orders','number'),greatest(coalesce((select max(number) from public.orders),1),(select last_value from public.orders_number_seq)),true);
  perform setval(pg_get_serial_sequence('public.audit','id'),greatest(coalesce((select max(id) from public.audit),1),(select last_value from public.audit_id_seq)),true);
 end $recover$;"""%(schema,literal(base64.b64encode(cipher).decode()),schema,literal(private),literal(CFG['projectUrl']))

def main():
 p=argparse.ArgumentParser();p.add_argument('object');p.add_argument('--confirm-missing-only',action='store_true');a=p.parse_args()
 if not a.confirm_missing_only or not re.fullmatch(r'auto-\d{8}T\d{6}Z-[a-f0-9]{16}\.pgp',a.object):raise Failure('Explicit valid backup selection required')
 key=os.environ.get('MISSMAKI_RESTORE_KEY','')
 if 'PRIVATE KEY' not in key:raise Failure('Missing protected restore key')
 admin=Admin()
 cipher=http(CFG['projectUrl']+'/storage/v1/object/'+CFG['bucket']+'/'+a.object,headers=storage_headers(),raw=True)
 funcs=admin.sql("select n.nspname schema from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname='pgp_pub_decrypt' and pg_get_function_identity_arguments(p.oid)='bytea, bytea' and n.nspname in ('extensions','public')")
 if len(funcs)!=1:raise Failure('Server decryption unavailable')
 sql=recovery_sql(cipher,key,funcs[0]['schema'])
 if len(sql)>100000:raise Failure('Recovery needs a server-side streaming plan; no partial restore attempted')
 admin.sql(sql,True)
 print('Missing business rows restored without overwriting existing orders; physical printing was not invoked')
if __name__=='__main__':
 try:main()
 except Exception as e:print(str(e) if isinstance(e,Failure) else 'Recovery stopped; private details not logged',file=sys.stderr);sys.exit(1)
