const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite'),{spawnSync}=require('node:child_process');
test('encrypted SQL export stays below TatNet cell limit and encrypts the snapshot once',async()=>{
 const db=new PGlite();try{
 await db.exec("create schema extensions;create sequence public.encryption_calls;create function extensions.dearmor(text) returns bytea language sql as $$select convert_to($1,'UTF8')$$;create function extensions.pgp_pub_encrypt(text,bytea,text) returns bytea language plpgsql volatile as $$begin perform nextval('public.encryption_calls');return decode(repeat('7f',120000),'hex');end$$;");
 const sql=spawnSync('python3',['-c',"import sys;sys.path.insert(0,'scripts/maintenance');from run import encrypted_snapshot_sql;print(encrypted_snapshot_sql('extensions',\"'fixture'\",'PUBLIC FIXTURE'))"],{encoding:'utf8'});assert.equal(sql.status,0);
 const parts=(await db.query(sql.stdout)).rows;assert.equal(parts.length,2);
 assert(parts.every(row=>Object.entries(row).filter(([k])=>/^c\d+$/.test(k)).every(([,v])=>v.length<=2048)));
 assert.equal((await db.query('select last_value::int n from public.encryption_calls')).rows[0].n,1);
 const decoded=spawnSync('python3',['-c',"import sys,json,hashlib;sys.path.insert(0,'scripts/maintenance');from run import decode_snapshot;print(hashlib.sha256(decode_snapshot(json.load(sys.stdin))).hexdigest())"],{input:JSON.stringify(parts),encoding:'utf8'});assert.equal(decoded.status,0,decoded.stderr);
 assert.equal(decoded.stdout.trim(),require('node:crypto').createHash('sha256').update(Buffer.alloc(120000,0x7f)).digest('hex'));
 }finally{await db.close();}
});
test('maintenance ledger: repeated apply is skipped, changed checksum fails, DDL and ledger roll back together',async()=>{
 const db=new PGlite();try{
 await db.exec('create role anon;create role authenticated;');await db.exec(fs.readFileSync('scripts/maintenance/bootstrap.sql','utf8'));
 const call=(v,h,sql)=>db.query('select missmaki_maintenance.apply($1,$2,$3) state',[v,h,sql]);
 assert.equal((await call(13,'a'.repeat(64),'create table public.fixture(id integer)')).rows[0].state,'applied');
 assert.equal((await call(13,'a'.repeat(64),'create table public.fixture(id integer)')).rows[0].state,'already-applied');
 await assert.rejects(call(13,'b'.repeat(64),'drop table public.fixture'),/Changed applied/);
 await assert.rejects(call(15,'a'.repeat(64),'select 1'),/sequence/);
 await assert.rejects(call(14,'b'.repeat(64),'create table public.partial(id integer);select 1/0'),/division by zero/);
 assert.equal((await db.query("select to_regclass('public.partial') missing")).rows[0].missing,null);
 assert.equal((await db.query('select count(*)::int n from missmaki_maintenance.migrations')).rows[0].n,1);
 await db.exec('set role anon');await assert.rejects(db.query('select * from missmaki_maintenance.migrations'),/permission denied/);
 }finally{await db.close();}
});
test('maintenance API contract, secret redaction, no automatic retry, private backup read-back and transaction parser',()=>{
 const r=spawnSync('python3',['-m','unittest','discover','-s','scripts/maintenance','-p','test_*.py'],{encoding:'utf8'});assert.equal(r.status,0,r.stdout+r.stderr);
});
test('missing-only recovery SQL runs atomically and never requires disabling FK enforcement',async()=>{
 const db=new PGlite();try{
 await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;create publication supabase_realtime;");
 await db.exec(fs.readFileSync('supabase/migrations/001_kitchen.sql','utf8'));
 await db.exec('create schema missmaki_guard;create table missmaki_guard.pickup_counter(singleton boolean primary key,last_value int,issued bigint);insert into missmaki_guard.pickup_counter values(true,0,0);create schema extensions;create function extensions.dearmor(text) returns bytea language sql as $$select convert_to($1,\'UTF8\')$$;create function extensions.pgp_pub_decrypt(bytea,bytea) returns text language sql as $$select convert_from($1,\'UTF8\')$$;');
 const r=spawnSync('python3',['-c',"import sys,json;sys.path.insert(0,'scripts/maintenance');from restore import recovery_sql;from run import CFG;print(recovery_sql(dict(format='missmaki-business',project=CFG['projectUrl'],version=1,orders=[],reviews=[],audit=[],pickupCounter=dict(issued=0,lastValue=0))))"],{encoding:'utf8'});assert.equal(r.status,0);assert(!r.stdout.includes('session_replication_role'));
 await db.exec(r.stdout);assert.equal((await db.query('select count(*)::int n from public.orders')).rows[0].n,0);
 const {randomUUID}=require('node:crypto'),buyer=randomUUID(),id=randomUUID();
 await db.query('insert into auth.users values($1)',[buyer]);
 const data={format:'missmaki-business',project:JSON.parse(fs.readFileSync('ops/maintenance.json')).projectUrl,version:1,pickupCounter:{issued:1,lastValue:1},orders:[{id,number:42,customer_id:buyer,request_id:randomUUID(),payload:{},name:"Синтетический ' тест",phone:'0000000000',address:'',area:'',fulfillment:'pickup',timing:'asap',items:[{sku:'fixture',name:'Тестовая позиция',price:100,quantity:1}],subtotal:100,delivery:0,total:100,comment:'Тест без настоящих персональных данных',payment:'При получении',status:'accepted',minutes:15,version:1,created_at:'2030-01-01T10:00:00Z',updated_at:'2030-01-01T10:00:00Z'}],reviews:[],audit:[]};
 const restored=spawnSync('python3',['-c',"import sys,json;sys.path.insert(0,'scripts/maintenance');from restore import recovery_sql;print(recovery_sql(json.load(sys.stdin)))"],{input:JSON.stringify(data),encoding:'utf8'});assert.equal(restored.status,0);
 await db.exec(restored.stdout);assert.equal((await db.query('select number::int n,name from public.orders where id=$1',[id])).rows[0].name,data.orders[0].name);
 await db.query("update public.orders set status='completed',version=2 where id=$1",[id]);
 await db.exec(restored.stdout);
 assert.deepEqual((await db.query('select status,version from public.orders where id=$1',[id])).rows,[{status:'completed',version:2}]);
 assert.equal((await db.query('select count(*)::int n from public.orders')).rows[0].n,1);
 assert.equal((await db.query('select last_value::int n from public.orders_number_seq')).rows[0].n,42);
 }finally{await db.close();}
});
test('backup storage policy remains private even if old policies permit all authenticated reads',async()=>{
 const db=new PGlite();try{
 await db.exec("create role anon;create role authenticated;create schema storage;create table storage.objects(bucket_id text);alter table storage.objects enable row level security;grant usage on schema storage to anon,authenticated;grant select on storage.objects to anon,authenticated;create policy existing_open_policy on storage.objects for select to public using(true);insert into storage.objects values('missmaki-private-backups'),('old-public-menu');");
 await db.exec(fs.readFileSync('scripts/maintenance/storage-isolation.sql','utf8'));
 for(const role of ['anon','authenticated']){await db.exec('set role '+role);assert.deepEqual((await db.query('select bucket_id from storage.objects')).rows,[{bucket_id:'old-public-menu'}]);await db.exec('reset role');}
 }finally{await db.close();}
});
test('live-shaped courier schema passes metadata-only guard in a read-only transaction',async()=>{
 const db=new PGlite();try{
  await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;create publication supabase_realtime;create schema cron;create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;");
  for(const name of ['001_kitchen','002_catalog','004_review_moderation_idempotency','005_submission_budgets','007_backup_and_test_records','008_pickup_cells','009_optional_pickup_contacts','010_flexible_phone','011_gifts_printing','012_print_recovery']){
   await db.exec(fs.readFileSync('supabase/migrations/'+name+'.sql','utf8'));
  }
  await db.exec(fs.readFileSync('scripts/maintenance/bootstrap.sql','utf8'));
  const r=spawnSync('python3',['-c',"import sys,json;sys.path.insert(0,'scripts/maintenance');from run import BASELINE_SQL,BASELINE_015_SHA,migration_body,ROOT;print(json.dumps([BASELINE_SQL,BASELINE_015_SHA,migration_body((ROOT/'supabase/migrations/015_courier_print.sql').read_text())]))"],{encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);const [probe,digest,migration]=JSON.parse(r.stdout);
  const old=()=>db.query(probe);
  assert.deepEqual((await old()).rows,[{phone:'10',printing:'12',courier:null,courier_sha:null}]);
  for(const v of [13,14])await db.query('select missmaki_maintenance.apply($1,$2,$3)',[v,'a'.repeat(64),'select 1']);
  await db.query('select missmaki_maintenance.apply($1,$2,$3)',[15,digest,migration]);
  await db.exec('begin read only');
  assert.deepEqual((await db.query(probe)).rows,[{phone:'10',printing:'15',courier:'true',courier_sha:digest}]);
  await db.exec('rollback');
  assert.deepEqual((await db.query('select count(*)::int as n from public.orders')).rows,[{n:0}]);
  await db.exec('set role anon');await assert.rejects(db.query(probe),/permission denied/);
 }finally{await db.close();}
});
