const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite');
test('013: UTC+3 two-hour boundary, closing, busy slots, both fulfillments and no ordinary-order changes',async()=>{
 const db=new PGlite();try{
 await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;create publication supabase_realtime;");
 await db.exec(fs.readFileSync('supabase/migrations/001_kitchen.sql','utf8'));await db.exec('create schema missmaki_guard');
 const sql=fs.readFileSync('supabase/migrations/013_preorder_lead_time.sql','utf8');assert.equal(sql,fs.readFileSync('supabase/INSTALL_PREORDER_013.sql','utf8'));await db.exec(sql);await db.exec(sql);
 await db.exec(fs.readFileSync('scripts/maintenance/verify-preorders.sql','utf8'));
 assert.equal((await db.query('select count(*)::int n from public.orders')).rows[0].n,0);
 for(const [now,first] of [['2030-01-02T09:00:00Z','14:00'],['2030-01-02T12:30:00Z','17:30'],['2030-01-02T15:15:00Z','20:30'],['2030-01-02T18:00:00Z','23:00']]){
  const r=await db.query("select to_char(slot,'HH24:MI') t from missmaki_guard.preorder_free_slots('2030-01-02',$1)",[now]);assert.equal(r.rows[0].t,first);
 }
 assert.equal((await db.query("select * from missmaki_guard.preorder_free_slots('2030-01-02','2030-01-02T18:00:01Z')")).rows.length,0);
 const id='11111111-1111-4111-8111-111111111111';await db.query('insert into auth.users values($1)',[id]);
 const now=(await db.query("select now() at time zone 'Europe/Moscow' t")).rows[0].t; // server clock is the only authority
 const row={customer_id:id,request_id:id,payload:{},name:'',phone:'',address:'',area:'',fulfillment:'pickup',timing:'preorder',items:[],subtotal:0,delivery:0,total:0,comment:''};
 async function insert(r){const keys=Object.keys(r);return db.query('insert into public.orders('+keys.join(',')+') values('+keys.map((_,i)=>'$'+(i+1)).join(',')+') returning id',Object.values(r));}
 for(const fulfillment of ['pickup','delivery'])await assert.rejects(insert({...row,fulfillment,requested_date:'2000-01-01',requested_time:'18:00'}),/2 часа/);
 // The trigger passes ordinary orders without validating preorder fields.
 await insert({...row,timing:'asap'});
 const today=(await db.query("select (now() at time zone 'Europe/Moscow')::date::text d")).rows[0].d;
 const schedule=(await db.query('select public.preorder_schedule($1) r',[today])).rows[0].r;assert(schedule.slots.length>0);assert(schedule.date>=today);assert.equal(schedule.leadMinutes,120);
 const date=schedule.date,time=schedule.slots[0];await insert({...row,request_id:'22222222-2222-4222-8222-222222222222',requested_date:date,requested_time:time});
 const next=(await db.query('select public.preorder_schedule($1) r',[date])).rows[0].r;assert(next.date!==date||!next.slots.includes(time));
 assert.equal((await db.query("select public.availability($1,$2) r",[date,time])).rows[0].r.available,false);
 const def=(await db.query("select pg_get_functiondef('missmaki_guard.preorder_lead_guard()'::regprocedure) d")).rows[0].d;
 assert(def.includes("now() at time zone 'Europe/Moscow'"));await db.exec(def.replace("now() at time zone 'Europe/Moscow'","timestamp '2030-01-02 12:00:00'"));
 for(const fulfillment of ['delivery','pickup']){
  await assert.rejects(insert({...row,request_id:require('node:crypto').randomUUID(),fulfillment,requested_date:'2030-01-02',requested_time:'13:30'}),/2 часа/);
  const valid=await insert({...row,request_id:require('node:crypto').randomUUID(),fulfillment,requested_date:'2030-01-02',requested_time:'14:00'});
  await db.query("update public.orders set status='rejected' where id=$1",[valid.rows[0].id]);
 }
 await db.exec('set role anon');assert((await db.query('select public.preorder_schedule($1) r',[today])).rows[0].r.slots.length>0);await assert.rejects(db.query('select * from public.orders'),/permission denied/);
 }finally{await db.close();}
});
