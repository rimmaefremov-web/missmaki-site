#!/usr/bin/env python3
"""TatNet owner API: never prints credentials, SQL responses or customer data."""
import argparse, base64, hashlib, json, os, re, secrets, sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError

ROOT=Path(__file__).resolve().parents[2]
CFG=json.loads((ROOT/'ops/maintenance.json').read_text())
class Failure(Exception): pass

def http(url, method='GET', payload=None, headers=None, raw=False):
    body=payload if isinstance(payload,bytes) else json.dumps(payload).encode() if payload is not None else None
    req=Request(url,data=body,method=method,headers={**({'Content-Type':'application/json'} if not raw else {}),**(headers or {})})
    try:
        with urlopen(req,timeout=45) as r:
            data=r.read(90*1024*1024)
            return data if raw else json.loads(data) if data else None
    except HTTPError as e:
        detail=''
        if '/storage/v1/' in url:
            # Classify known provider failures without logging its body or credentials.
            response=e.read(16384).decode('utf-8',errors='replace').lower()
            if any(s in response for s in ['jwt','token','signature','api key','apikey']):detail=' (Storage credential rejected)'
            elif any(s in response for s in ['file size','size limit','too large']):detail=' (Storage file-size policy)'
            elif any(s in response for s in ['already exists','duplicate']):detail=' (Storage object already exists)'
        raise Failure('HTTP request rejected: '+str(e.code)+detail) from None
    except Exception:
        raise Failure('Connection result unknown; operation was not automatically retried') from None

def literal(value): return "'"+str(value).replace("'","''")+"'"
def migration_body(text):
    # Only the single explicit outer transaction may be removed; nested transaction control fails closed.
    if re.search(r'\b(TRUNCATE|DROP\s+(TABLE|SCHEMA|DATABASE)|DELETE\s+FROM|ALTER\s+TABLE[^;]*DROP\s+COLUMN)\b',text,re.I):raise Failure('Destructive migration requires separate reviewed recovery plan')
    lines=text.splitlines();active=[i for i,l in enumerate(lines) if l.strip() and not l.lstrip().startswith('--')]
    if not active or lines[active[0]].strip().lower()!='begin;' or lines[active[-1]].strip().lower()!='commit;': raise Failure('Migration must have one outer transaction')
    lines[active[0]]=lines[active[-1]]=''
    if any(re.match(r'^\s*(commit|rollback|begin)\s*;',l,re.I) for l in lines): raise Failure('Unexpected transaction control')
    return '\n'.join(lines)

def rows(result):
    if not result.get('ok') or result.get('error'): raise Failure('SQL rejected; no response data logged')
    out=[]
    for item in result.get('results',[]):
        if item.get('truncated'):
            returned=item.get('rows',[])
            longest=max((len(str(value).encode()) for row in returned for value in row if value is not None),default=0)
            raise Failure('SQL response truncated; returned rows '+str(len(returned))+'; longest cell bytes '+str(longest))
        cols=item.get('columns',[])
        out.extend(dict(zip(cols,r)) for r in item.get('rows',[]))
    return out

# Reviewed courier migration from the last successful production deployment.
# Keep the digest explicit: a modified local migration must not authorize itself.
BASELINE_015_SHA='1a8e8dea900cb2450690675d06fa88bdf9252f1ee7fee6cf9b686a58d1f2956e'
BASELINE_SQL="""select public.phone_policy()->>'version' as phone,
 features->>'version' as printing, features->>'courier' as courier,
 (select sha256 from missmaki_maintenance.migrations where version=15) as courier_sha
 from (select public.print_features() as features) as baseline"""

class Admin:
    def __init__(self):
        token=os.environ.get('TATNET_API_KEY','')
        if not token: raise Failure('Missing TATNET_API_KEY environment secret')
        self.headers={'Authorization':'Bearer '+token}
        data=http(CFG['api']+'/supabase?limit=200',headers=self.headers)
        matches=[d for d in data.get('data',[]) if d.get('name')==CFG['databaseName']]
        if len(matches)!=1 or data.get('count',0)>200: raise Failure('Database identity is ambiguous')
        d=matches[0]
        pinned=CFG.get('databaseId')
        if not pinned or d.get('id')!=pinned:raise Failure('Pinned database identity mismatch')
        if d.get('read_only'): raise Failure('Database is read-only')
        self.id=d['id']
        if not re.fullmatch(r'[a-fA-F0-9-]{36}',self.id): raise Failure('Unexpected database ID')
        # Known installed policy markers bind this deployment to the existing MissMaki schema.
        courier=ROOT/'supabase/migrations/015_courier_print.sql'
        if hashlib.sha256(courier.read_bytes()).hexdigest()!=BASELINE_015_SHA:
            raise Failure('Reviewed courier migration checksum mismatch')
        found=self.sql(BASELINE_SQL,False)
        if found!=[{'phone':'10','printing':'15','courier':'true','courier_sha':BASELINE_015_SHA}]:
            raise Failure('Unexpected database baseline')
    def sql(self,sql,write=False):
        if len(sql)>100000: raise Failure('SQL exceeds documented TatNet limit')
        return rows(http(CFG['api']+'/supabase/'+self.id+('/sql' if write else '/query'),method='POST',payload={'sql':sql,'timeout_ms':30000,'max_rows':1000},headers=self.headers))
    def apply(self,item):
        text=(ROOT/item['path']).read_text();sha=hashlib.sha256(text.encode()).hexdigest()
        sql="select missmaki_maintenance.apply(%s,%s,%s) state"%(int(item['version']),literal(sha),literal(migration_body(text)))
        try: return self.sql(sql,True)
        except Failure:
            # Never repeat a write after a timeout. A completed ledger record can resolve the ambiguity.
            result=self.sql('select sha256 from missmaki_maintenance.migrations where version='+str(int(item['version'])))
            if result and result[0]['sha256']==sha:return [{'state':'confirmed-after-response-loss'}]
            raise Failure('Migration not confirmed; stopped without retry') from None

def storage_headers():
    key=os.environ.get('MISSMAKI_STORAGE_KEY','')
    if not key: raise Failure('Missing MISSMAKI_STORAGE_KEY environment secret')
    if not key.startswith('sb_secret_'):
        try: role=json.loads(base64.urlsafe_b64decode(key.split('.')[1]+'==='))['role']
        except Exception: raise Failure('Expected server-only Storage key') from None
        if role!='service_role': raise Failure('Public/client key is not a backup credential')
    return {'apikey':key,'Authorization':'Bearer '+key}

def encrypted_snapshot_sql(schema,snapshot,public):
    # TatNet clips individual SQL cells at ~4 KiB. Keep every base64 cell <=2 KiB.
    # One MATERIALIZED encryption preserves a single consistent DB snapshot;
    # 64 columns x 1000 rows can transfer the existing 64 MiB safety ceiling.
    columns=','.join("substring(c from pos+%d for 2048) c%d"%(i*2048,i) for i in range(64))
    return "with encrypted as materialized(select %s.pgp_pub_encrypt((%s)::text,%s.dearmor(%s),'compress-algo=1') cipher), encoded as materialized(select encode(cipher,'base64') c,octet_length(cipher) bytes,encode(sha256(cipher),'hex') checksum from encrypted) select pos,bytes,checksum,%s from encoded cross join lateral generate_series(1,length(c),131072) pos order by pos"%(schema,snapshot,schema,literal(public),columns)

def decode_snapshot(parts):
    if not parts:raise Failure('Missing complete encrypted snapshot')
    try:
        size=int(parts[0]['bytes']);digest=parts[0]['checksum']
        if not 64<size<64*1024*1024 or not re.fullmatch('[a-f0-9]{64}',digest):raise ValueError()
        chunks=[]
        for i,row in enumerate(parts):
            if int(row['pos'])!=1+i*131072 or int(row['bytes'])!=size or row['checksum']!=digest:raise ValueError()
            for col in range(64):
                cell=row['c'+str(col)]
                if not isinstance(cell,str) or len(cell)>2048:raise ValueError()
                chunks.append(cell)
        encrypted=base64.b64decode(re.sub(r'\s','', ''.join(chunks)),validate=True)
        if len(encrypted)!=size or hashlib.sha256(encrypted).hexdigest()!=digest:raise ValueError()
        return encrypted
    except Exception:
        raise Failure('Encrypted snapshot parts are incomplete or damaged; backup/updates blocked') from None

def backup(admin):
    # Only the public encryption key is sent to Russia. Plain customer data never enter this runner.
    public=(ROOT/'ops/backup-public.asc').read_text()
    if 'PRIVATE KEY' in public or 'PUBLIC KEY' not in public: raise Failure('Invalid public backup key')
    print('Backup phase: private Storage isolation',flush=True)
    admin.sql((ROOT/'scripts/maintenance/storage-isolation.sql').read_text(),True)
    print('Backup phase: server encryption capability',flush=True)
    funcs=admin.sql("select n.nspname schema from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname='pgp_pub_encrypt' and pg_get_function_identity_arguments(p.oid)='text, bytea' and n.nspname in ('extensions','public')")
    if len(funcs)!=1: raise Failure('Server pgcrypto encryption unavailable; backup/updates blocked')
    schema=funcs[0]['schema']
    snapshot="jsonb_build_object('format','missmaki-business','version',1,'createdAt',now(),'project',%s,'pickupCounter',(select jsonb_build_object('lastValue',last_value,'issued',issued) from missmaki_guard.pickup_counter where singleton),'orders',(select coalesce(jsonb_agg(to_jsonb(o) order by o.number),'[]') from public.orders o),'reviews',(select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at),'[]') from public.reviews r),'audit',(select coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]') from public.audit a))"%literal(CFG['projectUrl'])
    sql=encrypted_snapshot_sql(schema,snapshot,public)
    print('Backup phase: server-encrypted snapshot',flush=True)
    result=admin.sql(sql)
    encrypted=decode_snapshot(result)
    headers=storage_headers();base=CFG['projectUrl']+'/storage/v1';bucket=CFG['bucket']
    print('Backup phase: Storage bucket metadata',flush=True)
    buckets=http(base+'/bucket',headers=headers)
    existing=next((b for b in buckets if b.get('id')==bucket),None)
    if existing is None:
        print('Backup phase: create private bucket with provider default limits',flush=True)
        http(base+'/bucket',method='POST',payload={'id':bucket,'name':bucket,'public':False},headers=headers)
    elif existing.get('public') is not False: raise Failure('Backup bucket must be private')
    # Unique immutable names. Do not overwrite any prior verified backup.
    name='auto-'+datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')+'-'+secrets.token_hex(8)+'.pgp'
    print('Backup phase: upload encrypted file',flush=True)
    http(base+'/object/'+bucket+'/'+name,method='POST',payload=encrypted,headers={**headers,'Content-Type':'application/octet-stream','x-upsert':'false'},raw=True)
    print('Backup phase: authenticated read-back',flush=True)
    received=http(base+'/object/'+bucket+'/'+name,headers=headers,raw=True)
    digest=hashlib.sha256(encrypted).hexdigest()
    if hashlib.sha256(received).hexdigest()!=digest: raise Failure('Backup read-back failed; migration blocked')
    print('Encrypted backup uploaded and read back; file '+name+'; bytes '+str(len(encrypted))+'; SHA256 '+digest,flush=True)
    # Retain seven most recent verified-format files; never touch other names or data.
    objects=http(base+'/object/list/'+bucket,method='POST',payload={'prefix':'','limit':1000,'sortBy':{'column':'name','order':'desc'}},headers=headers)
    valid=[o['name'] for o in objects if re.fullmatch(r'auto-\d{8}T\d{6}Z-[a-f0-9]{16}\.pgp',o.get('name',''))]
    if len(objects)>=1000: raise Failure('Backup listing needs review; no retention deletion performed')
    remove=[name for name in sorted(valid,reverse=True)[CFG['keepBackups']:] if name!=os.environ.get('MISSMAKI_PIN_BACKUP')]
    if remove:print('Older backups preserved; retention deletion requires separate owner approval')
    return name

def main():
    parser=argparse.ArgumentParser();parser.add_argument('mode',choices=['check','backup','migrate']);args=parser.parse_args()
    admin=Admin()
    if args.mode=='check': print('Target database identity and baseline confirmed; ID '+admin.id+'; name '+CFG['databaseName']);return
    if not CFG.get('databaseId'):raise Failure('Database identity needs one-time pinning from the read-only check; no write performed')
    backup(admin)
    if args.mode=='backup':return
    admin.sql((ROOT/'scripts/maintenance/bootstrap.sql').read_text(),True)
    for item in CFG['migrations']:
        if item['version']==16 and not admin.sql('select version from missmaki_maintenance.migrations where version=16'):
            booked=admin.sql("select count(*)::text booked from public.orders where timing='preorder' and requested_date in (date '2027-01-01',date '2027-01-02') and status in ('new','accepted') and not is_test")
            if booked!=[{'booked':'0'}]:raise Failure('Existing holiday preorders need owner review; no holiday change applied')
        result=admin.apply(item);print('Migration',item['version'],result[0]['state'])
    final=admin.sql("select (public.preorder_schedule(null)->>'leadMinutes') minutes")
    if final!=[{'minutes':'120'}]:raise Failure('Post-migration check failed')
    admin.sql((ROOT/'scripts/maintenance/verify-preorders.sql').read_text(),True)
    print('Installed preorder guard verified for delivery and pickup on temporary data only')
    if any(item['version']==14 for item in CFG['migrations']):
        state=admin.sql("select (public.customer_order_state(null)->>'version') version, (public.customer_order_state(null)->'order'='null'::jsonb)::text empty, (not p.prosecdef and not has_function_privilege('anon',p.oid,'execute') and has_function_privilege('authenticated',p.oid,'execute'))::text restricted from pg_proc p where p.oid='public.customer_order_state(uuid)'::regprocedure")
        if state!=[{'version':'14','empty':'true','restricted':'true'}]:raise Failure('Customer timing API verification failed')
        print('Read-only customer timing API verified without reading customer records')
    if any(item['version']==15 for item in CFG['migrations']):
        state=admin.sql("select (public.print_features()->>'courier')::text ready, (not has_function_privilege('anon','public.print_courier(uuid,uuid)','execute') and not has_function_privilege('anon','public.print_claim_v2(uuid,uuid,boolean)','execute') and not has_function_privilege('authenticated','missmaki_guard.claim_print_job(uuid,uuid,boolean,boolean)','execute'))::text restricted")
        if state!=[{'ready':'true','restricted':'true'}]:raise Failure('Courier print API verification failed')
        print('Courier print API and restricted access verified without creating orders')
    if any(item['version']==16 for item in CFG['migrations']):
        if admin.sql((ROOT/'scripts/maintenance/verify-new-year.sql').read_text())!=[{'ready':'true'}]:raise Failure('Holiday verification failed')
        print('New Year dates and insert-only guard verified without creating orders')
    print('Server policy verified; frontend deployment may proceed')
if __name__=='__main__':
    try:main()
    except Exception as e:
        print(str(e) if isinstance(e,Failure) else 'Maintenance stopped; no sensitive exception details logged',file=sys.stderr);sys.exit(1)
