const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite'),{spawnSync}=require('node:child_process');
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
 const r=spawnSync('python3',['-c',"import sys,json;sys.path.insert(0,'scripts/maintenance');from restore import recovery_sql;from run import CFG;print(recovery_sql(json.dumps(dict(format='missmaki-business',project=CFG['projectUrl'],version=1,orders=[],reviews=[],audit=[],pickupCounter=dict(issued=0,lastValue=0))).encode(),'PRIVATE FIXTURE','extensions'))"],{encoding:'utf8'});assert.equal(r.status,0);assert(!r.stdout.includes('session_replication_role'));
 await db.exec(r.stdout);assert.equal((await db.query('select count(*)::int n from public.orders')).rows[0].n,0);
 }finally{await db.close();}
});
test('backup storage policy remains private even if old policies permit all authenticated reads',async()=>{
 const db=new PGlite();try{
 await db.exec("create role anon;create role authenticated;create schema storage;create table storage.objects(bucket_id text);alter table storage.objects enable row level security;grant usage on schema storage to anon,authenticated;grant select on storage.objects to anon,authenticated;create policy existing_open_policy on storage.objects for select to public using(true);insert into storage.objects values('missmaki-private-backups'),('old-public-menu');");
 await db.exec(fs.readFileSync('scripts/maintenance/storage-isolation.sql','utf8'));
 for(const role of ['anon','authenticated']){await db.exec('set role '+role);assert.deepEqual((await db.query('select bucket_id from storage.objects')).rows,[{bucket_id:'old-public-menu'}]);await db.exec('reset role');}
 }finally{await db.close();}
});
