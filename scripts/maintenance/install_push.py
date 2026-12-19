"""Owner-approved opt-in push install, after encrypted backup. No changes to order rows."""
import json, secrets, subprocess, time

def install(admin, http, cfg, root, Failure, literal):
    slug='missmaki-order-push'
    job='missmaki-order-push-v1'
    api=cfg['api']+'/supabase/'+admin.id
    def request(path,method='GET',payload=None):
        value=http(api+path,method=method,payload=payload,headers=admin.headers)
        return value.get('data',value) if isinstance(value,dict) else value
    def check_state():
        return admin.sql("select to_regclass('mm_push.worker') is not null as exists")[0]['exists']
    if str(check_state()).lower()=='true':
        state=admin.sql("select installed::text installed from mm_push.worker where singleton")
        if state==[{'installed':'true'}]:
            print('Push installation already present; settings preserved',flush=True)
            return
    print('Push preflight: server functions and scheduler',flush=True)
    funcs=admin.sql("select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='cron' and proname in ('schedule','invoke_function','unschedule')")
    if len({x['proname'] for x in funcs})!=3:raise Failure('Push scheduler unavailable; no order changes')
    # Confirm the existing deployment credential has the separately scoped function access.
    request('/functions')
    code=(root/'experiments/iphone-push/index.ts').read_text()
    existing=None
    try: existing=request('/functions/'+slug)
    except Failure as e:
        if '404' not in str(e):raise
    if existing is None:
        build=request('/functions/'+slug+'/deploy','POST',{'entrypoint_path':'index.ts','files':{'index.ts':code},'replace':False})
        bid=build.get('build_id')
        if not bid:raise Failure('Push build identity missing')
        for _ in range(60):
            status=request('/functions/'+slug+'/builds/'+bid)
            if status.get('status')=='success':break
            if status.get('status') in ('error','failed','cancelled'):raise Failure('Push function build failed')
            time.sleep(3)
        else:raise Failure('Push build not confirmed')
    else:
        if existing.get('files',{}).get('index.ts')!=code:raise Failure('Existing push function differs; not overwritten')
        # A previous interrupted deployment may have completed; cron heartbeat below verifies it.
    print('Push function available; installing disabled isolated schema',flush=True)
    admin.sql((root/'experiments/iphone-push/schema.sql').read_text(),True)
    key=json.loads(subprocess.check_output(['node','-e',"const c=require('node:crypto').createECDH('prime256v1');c.generateKeys();let d=c.getPrivateKey();if(d.length<32)d=Buffer.concat([Buffer.alloc(32-d.length),d]);console.log(JSON.stringify({public:c.getPublicKey().toString('base64url'),private:d.toString('base64url')}))"],text=True))
    token=secrets.token_urlsafe(32)
    admin.sql("insert into mm_push.worker(singleton,token,private_key,public_key) values(true,"+literal(token)+","+literal(key['private'])+","+literal(key['public'])+") on conflict do nothing",True)
    admin.sql("update mm_push.config c set public_key=w.public_key,enabled=false from mm_push.worker w where c.singleton and w.singleton",True)
    perms=admin.sql("select (not has_function_privilege('anon','public.mm_push_claim()','execute') and not has_function_privilege('authenticated','public.mm_push_worker(text)','execute') and not has_function_privilege('anon','public.mm_push_worker(text)','execute') and not has_table_privilege('authenticated','mm_push.worker','select') and has_function_privilege('service_role','public.mm_push_worker(text)','execute'))::text safe")
    if perms!=[{'safe':'true'}]:raise Failure('Push privileges not verified; disabled')
    admin.sql("update mm_push.worker set heartbeat=null where singleton",True)
    scheduled=False
    try:
        # The stored cron command references a private token; no token appears in repository or logs.
        command="select cron.invoke_function('"+slug+"',jsonb_build_object('token',token)) from mm_push.worker where singleton"
        admin.sql("select cron.schedule("+literal(job)+",'* * * * *',"+literal(command)+")",True)
        scheduled=True
        print('Waiting for authenticated worker heartbeat while no notifications can be sent',flush=True)
        for _ in range(36):
            if admin.sql("select (heartbeat>now()-interval '2 minutes')::text alive from mm_push.worker where singleton")==[{'alive':'true'}]:break
            time.sleep(5)
        else:raise Failure('Push worker not verified; notifications remain disabled')
        admin.sql("begin; update mm_push.worker set installed=true where singleton; update mm_push.config set enabled=true where singleton; commit;",True)
        print('Push available for administrator device enrollment; orders untouched',flush=True)
    except Exception:
        try:admin.sql("update mm_push.config set enabled=false where singleton; update mm_push.worker set installed=false where singleton",True)
        except Exception:pass
        if scheduled:
            try:admin.sql("select cron.unschedule("+literal(job)+")",True)
            except Exception:pass
        raise
