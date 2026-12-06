#!/usr/bin/env python3
"""Explicit recovery of MISSING business rows only; requires owner-decrypted JSON on a trusted local device."""
import argparse,json,os,sys
from pathlib import Path
from run import Admin,CFG,Failure,literal

def recovery_sql(data):
 return """do $recover$
 declare d jsonb;t record;
 begin
  set local lock_timeout='5s';
  perform pg_advisory_xact_lock(110013);
  d=%s::jsonb;
  if d->>'format' is distinct from 'missmaki-business' or d->>'project' is distinct from %s or (d->>'version')::integer is distinct from 1 then raise exception 'Wrong backup identity';end if;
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
 end $recover$;"""%(literal(json.dumps(data,ensure_ascii=False)),literal(CFG['projectUrl']))

def main():
 p=argparse.ArgumentParser();p.add_argument('--json-file',required=True);p.add_argument('--confirm-missing-only',action='store_true');a=p.parse_args()
 if os.environ.get('GITHUB_ACTIONS')=='true':raise Failure('Recovery belongs on the owner trusted device, not GitHub Actions')
 if not a.confirm_missing_only:raise Failure('Explicit missing-only confirmation required')
 path=Path(a.json_file)
 if path.stat().st_size>64*1024*1024:raise Failure('Recovery file exceeds safe size')
 data=json.loads(path.read_text())
 if data.get('format')!='missmaki-business' or data.get('project')!=CFG['projectUrl'] or data.get('version')!=1:raise Failure('Wrong backup identity')
 sql=recovery_sql(data)
 if len(sql)>100000:raise Failure('Recovery needs a server-side streaming plan; no partial restore attempted')
 admin=Admin();admin.sql(sql,True)
 print('Missing business rows restored without overwriting existing orders; physical printing was not invoked')
if __name__=='__main__':
 try:main()
 except Exception as e:print(str(e) if isinstance(e,Failure) else 'Recovery stopped; private details not logged',file=sys.stderr);sys.exit(1)
