#!/usr/bin/env python3
"""TatNet owner API: never prints credentials, SQL responses or customer data."""
import argparse, base64, hashlib, json, os, re, secrets, sys, tempfile, subprocess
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
        raise Failure('HTTP request rejected: '+str(e.code)) from None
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
        if item.get('truncated'): raise Failure('SQL response truncated')
        cols=item.get('columns',[])
        out.extend(dict(zip(cols,r)) for r in item.get('rows',[]))
    return out

class Admin:
    def __init__(self):
        token=os.environ.get('TATNET_API_KEY','')
        if not token: raise Failure('Missing TATNET_API_KEY environment secret')
        self.headers={'Authorization':'Bearer '+token}
        data=http(CFG['api']+'/supabase?limit=200',headers=self.headers)
        matches=[d for d in data.get('data',[]) if d.get('name')==CFG['databaseName']]
        if len(matches)!=1 or data.get('count',0)>200: raise Failure('Database identity is ambiguous')
        d=matches[0]
        if CFG.get('databaseId') and d['id']!=CFG['databaseId']:raise Failure('Pinned database identity mismatch')
        if d.get('read_only'): raise Failure('Database is read-only')
        self.id=d['id']
        if not re.fullmatch(r'[a-fA-F0-9-]{36}',self.id): raise Failure('Unexpected database ID')
        # Known installed policy markers bind this deployment to the existing MissMaki schema.
        found=self.sql("select public.phone_policy()->>'version' phone,public.print_features()->>'version' printing",False)[0]
        if found!={'phone':'10','printing':'12'}: raise Failure('Unexpected database baseline')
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

def backup(admin):
    # Only the public encryption key is sent to Russia. Plain customer data never enter this runner.
    public=(ROOT/'ops/backup-public.asc').read_text()
    if 'PRIVATE KEY' in public or 'PUBLIC KEY' not in public: raise Failure('Invalid public backup key')
    admin.sql((ROOT/'scripts/maintenance/storage-isolation.sql').read_text(),True)
    funcs=admin.sql("select n.nspname schema from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname='pgp_pub_encrypt' and pg_get_function_identity_arguments(p.oid)='text, bytea' and n.nspname in ('extensions','public')")
    if len(funcs)!=1: raise Failure('Server pgcrypto encryption unavailable; backup/updates blocked')
    schema=funcs[0]['schema']
    snapshot="jsonb_build_object('format','missmaki-business','version',1,'createdAt',now(),'project',%s,'pickupCounter',(select jsonb_build_object('lastValue',last_value,'issued',issued) from missmaki_guard.pickup_counter where singleton),'orders',(select coalesce(jsonb_agg(to_jsonb(o) order by o.number),'[]') from public.orders o),'reviews',(select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at),'[]') from public.reviews r),'audit',(select coalesce(jsonb_agg(to_jsonb(a) order by a.id),'[]') from public.audit a))"%literal(CFG['projectUrl'])
    sql="select encode(%s.pgp_pub_encrypt((%s)::text,%s.dearmor(%s),'compress-algo=1'),'base64') ciphertext"%(schema,snapshot,schema,literal(public))
    result=admin.sql(sql)
    if len(result)!=1: raise Failure('Missing complete encrypted snapshot')
    encrypted=base64.b64decode(result[0]['ciphertext'])
    if not 64<len(encrypted)<64*1024*1024: raise Failure('Unexpected backup size')
    headers=storage_headers();base=CFG['projectUrl']+'/storage/v1';bucket=CFG['bucket']
    buckets=http(base+'/bucket',headers=headers)
    existing=next((b for b in buckets if b.get('id')==bucket),None)
    if existing is None:
        http(base+'/bucket',method='POST',payload={'id':bucket,'name':bucket,'public':False,'file_size_limit':64*1024*1024},headers=headers)
    elif existing.get('public') is not False: raise Failure('Backup bucket must be private')
    # Unique immutable names. Do not overwrite any prior verified backup.
    name='auto-'+datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')+'-'+secrets.token_hex(8)+'.pgp'
    http(base+'/object/'+bucket+'/'+name,method='POST',payload=encrypted,headers={**headers,'Content-Type':'application/octet-stream','x-upsert':'false'},raw=True)
    received=http(base+'/object/'+bucket+'/'+name,headers=headers,raw=True)
    digest=hashlib.sha256(encrypted).hexdigest()
    if hashlib.sha256(received).hexdigest()!=digest: raise Failure('Backup read-back failed; migration blocked')
    print('Encrypted backup uploaded and read back; SHA256 '+digest)
    # Retain seven most recent verified-format files; never touch other names or data.
    objects=http(base+'/object/list/'+bucket,method='POST',payload={'prefix':'','limit':1000,'sortBy':{'column':'name','order':'desc'}},headers=headers)
    valid=[o['name'] for o in objects if re.fullmatch(r'auto-\d{8}T\d{6}Z-[a-f0-9]{16}\.pgp',o.get('name',''))]
    if len(objects)>=1000: raise Failure('Backup listing needs review; no retention deletion performed')
    remove=[name for name in sorted(valid,reverse=True)[CFG['keepBackups']:] if name!=os.environ.get('MISSMAKI_PIN_BACKUP')]
    if remove:http(base+'/object/'+bucket,method='DELETE',payload={'prefixes':remove},headers=headers)
    return name

def check_restore_key(admin):
    key=os.environ.get('MISSMAKI_RESTORE_KEY','')
    if 'PRIVATE KEY' not in key: raise Failure('Missing protected MISSMAKI_RESTORE_KEY')
    funcs=admin.sql("select n.nspname schema from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.proname='pgp_pub_encrypt' and pg_get_function_identity_arguments(p.oid)='text, bytea' and n.nspname in ('extensions','public')")
    if len(funcs)!=1:raise Failure('Server pgcrypto unavailable')
    schema=funcs[0]['schema'];public=(ROOT/'ops/backup-public.asc').read_text()
    r=admin.sql("select encode(%s.pgp_pub_encrypt('MISSMAKI-KEY-CHECK',%s.dearmor(%s)),'base64') ciphertext"%(schema,schema,literal(public)))
    # This decrypts a fixed NONPERSONAL marker only, never the customer snapshot.
    with tempfile.TemporaryDirectory(prefix='mm-key-check-') as folder:
        os.chmod(folder,0o700)
        imported=subprocess.run(['gpg','--homedir',folder,'--batch','--import'],input=key.encode(),capture_output=True,timeout=30)
        if imported.returncode:raise Failure('Restore key import failed')
        probe=subprocess.run(['gpg','--homedir',folder,'--batch','--decrypt'],input=base64.b64decode(r[0]['ciphertext']),capture_output=True,timeout=30)
        if probe.returncode or probe.stdout!=b'MISSMAKI-KEY-CHECK':raise Failure('Public/private backup keys do not match')

def main():
    parser=argparse.ArgumentParser();parser.add_argument('mode',choices=['check','backup','migrate']);args=parser.parse_args()
    admin=Admin()
    if args.mode=='check': print('Target database identity and baseline confirmed; ID '+admin.id+'; name '+CFG['databaseName']);return
    if not CFG.get('databaseId'):raise Failure('Database identity needs one-time pinning from the read-only check; no write performed')
    check_restore_key(admin)
    backup(admin)
    if args.mode=='backup':return
    admin.sql((ROOT/'scripts/maintenance/bootstrap.sql').read_text(),True)
    for item in CFG['migrations']:
        result=admin.apply(item);print('Migration',item['version'],result[0]['state'])
    final=admin.sql("select (public.preorder_schedule(null)->>'leadMinutes') minutes")
    if final!=[{'minutes':'120'}]:raise Failure('Post-migration check failed')
    print('Server policy verified; frontend deployment may proceed')
if __name__=='__main__':
    try:main()
    except Exception as e:
        print(str(e) if isinstance(e,Failure) else 'Maintenance stopped; no sensitive exception details logged',file=sys.stderr);sys.exit(1)
