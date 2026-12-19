const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');
test('iPhone push: isolated permissions, disabled by default, order deduplication, test-only send, reminder and revocation',async()=>{
 const db=new PGlite(),admin=randomUUID(),employee=randomUUID(),buyer=randomUUID(),device='https://web.push.apple.com/test-fixture';
 const subscription={endpoint:device,keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}};
 const scalar=async(sql,params=[])=>Object.values((await db.query(sql,params)).rows[0])[0];
 const role=async(name,user=null)=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user||'']);await db.exec('set role '+name);};
 const root=async()=>db.exec('reset role');
 try{
  await db.exec("create role anon;create role authenticated;create role service_role;create schema auth;create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;create table public.staff(user_id uuid primary key, role text not null);create table public.orders(id uuid primary key default gen_random_uuid(),number bigint generated always as identity,total integer,fulfillment text,status text,is_test boolean,created_at timestamptz not null default now());");
  await db.query("insert into public.staff values($1,'admin'),($2,'employee')",[admin,employee]);
  const migration=fs.readFileSync('experiments/iphone-push/schema.sql','utf8');await db.exec(migration);await db.exec(migration);
  await role('authenticated',admin);assert.equal((await scalar('select public.mm_push_config()')).enabled,false);
  await assert.rejects(db.query('select public.mm_push_enroll($1)',[subscription]),/недоступны/);
  await root();await db.exec("update mm_push.config set enabled=true,public_key='fixture'");
  for(const u of [employee,buyer]){await role('authenticated',u);assert.equal((await scalar('select public.mm_push_config()')).enabled,false);await assert.rejects(db.query('select public.mm_push_enroll($1)',[subscription]),/недоступны/);}
  await role('anon');await assert.rejects(db.query('select public.mm_push_config()'),/permission denied/);
  await role('authenticated',admin);assert.equal((await scalar('select public.mm_push_config()')).enabled,true);
  await assert.rejects(db.query('select public.mm_push_enroll($1)',[{...subscription,endpoint:'https://example.test/invalid'}]),/Некорректная/);
  assert.equal(await scalar('select public.mm_push_enroll($1)',[subscription]),true);
  assert.equal(await scalar('select public.mm_push_enroll($1)',[subscription]),true);
  await assert.rejects(db.query('select public.mm_push_claim()'),/permission denied/);
  await assert.rejects(db.query('select * from mm_push.devices'),/permission denied/);
  assert.equal(await scalar('select public.mm_push_test($1)',[device]),true);
  await assert.rejects(db.query('select public.mm_push_test($1)',[device]),/подождите/);
  await role('service_role');let jobs=await scalar('select public.mm_push_claim()');assert.equal(jobs.length,1);assert.equal(jobs[0].kind,'test');
  assert.equal(await scalar('select public.mm_push_can_send($1)',[jobs[0].id]),true);
  await db.query("select public.mm_push_result($1,'sent')",[jobs[0].id]);assert.deepEqual(await scalar('select public.mm_push_claim()'),[]);
  await root();assert.equal(await scalar('select count(*)::int from public.orders'),0);
  await db.exec("update mm_push.devices set enrolled_at=now()-interval '10 minutes'");
  await db.exec("insert into public.orders(total,fulfillment,status,is_test,created_at) values(100,'delivery','new',true,now()),(200,'pickup','new',false,now()-interval '11 minutes'),(300,'pickup','accepted',false,now()-interval '3 minutes'),(400,'delivery','new',false,now()-interval '3 minutes')");
  await role('service_role');jobs=await scalar('select public.mm_push_claim()');assert.equal(jobs.length,3);assert.deepEqual(jobs.map(x=>[x.kind,x.total]).sort(),[['new',300],['new',400],['reminder',400]]);
  assert.deepEqual(await scalar('select public.mm_push_claim()'),[]);
  const reminder=jobs.find(j=>j.kind==='reminder');assert.equal(await scalar('select public.mm_push_can_send($1)',[reminder.id]),true);
  await root();await db.exec("update public.orders set status='accepted' where total=400");
  await role('service_role');assert.equal(await scalar('select public.mm_push_can_send($1)',[reminder.id]),false);await db.query("select public.mm_push_result($1,'skipped')",[reminder.id]);
  await role('authenticated',buyer);await scalar('select public.mm_push_disable($1)',[device]);
  await root();assert.equal(await scalar('select count(*)::int from mm_push.devices'),1);
  await role('authenticated',admin);await scalar('select public.mm_push_disable($1)',[device]);
  await role('service_role');assert.equal(await scalar('select public.mm_push_can_send($1)',[jobs[0].id]),false);assert.deepEqual(await scalar('select public.mm_push_claim()'),[]);
  await root();assert.equal(await scalar('select count(*)::int from public.orders'),4);
 }finally{await db.close();}
});
