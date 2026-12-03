const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{randomUUID}=require('node:crypto'),{PGlite}=require('@electric-sql/pglite');
const T=require('../shared/thermal.js');
test('thermal: exact raster size, transparent white, black bit order and bounded dimensions',()=>{
 assert.deepEqual([...T.dither(new Uint8ClampedArray([0,0,0,255,255,255,255,255]),2,1)],[128]);
 assert.deepEqual([...T.dither(new Uint8ClampedArray([0,0,0,0]),1,1)],[0]);
 const b=T.raster(new Uint8Array([128]),1,1);assert.deepEqual([...b],[29,118,48,0,1,0,1,0,128]);assert.throws(()=>T.raster(new Uint8Array(1),576,1));assert.throws(()=>T.dither([],577,1));
});
test('gift migration: private pixels, atomic checkout, all four order types, one auto job, ambiguity and deletion',async()=>{
 const db=new PGlite(),buyer=randomUUID(),other=randomUUID(),admin=randomUUID(),device=randomUUID();
 try{
 await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;create publication supabase_realtime;");
 for(const f of ['001_kitchen.sql','002_catalog.sql','004_review_moderation_idempotency.sql','005_submission_budgets.sql','007_backup_and_test_records.sql','008_pickup_cells.sql','009_optional_pickup_contacts.sql','010_flexible_phone.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+f,'utf8'));
 await db.exec("create schema cron;create table cron.jobs(name text primary key,schedule text,command text);create function cron.schedule(text,text,text) returns bigint language sql as $$insert into cron.jobs values($1,$2,$3) on conflict(name) do update set schedule=$2,command=$3 returning 1::bigint$$;");
 const sql=fs.readFileSync('supabase/migrations/011_gifts_printing.sql','utf8');assert.equal(sql,fs.readFileSync('supabase/INSTALL_GIFTS_PRINT_011.sql','utf8'));await db.exec(sql);await db.exec(sql);
 assert.equal((await db.query('select count(*)::int n from public.orders')).rows[0].n,0);assert.equal((await db.query('select count(*)::int n from cron.jobs')).rows[0].n,1);
 const def=(await db.query("select pg_get_functiondef('public.create_order(uuid,jsonb)'::regprocedure) s")).rows[0].s;await db.exec(def.replace("tm=now() at time zone 'Europe/Moscow';","tm=date_trunc('day',now() at time zone 'Europe/Moscow')+interval '15 hours';"));
 for(const u of [buyer,other,admin])await db.query('insert into auth.users values($1)',[u]);await db.query("insert into public.staff values($1,'admin')",[admin]);
 async function role(u){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);await db.exec('set role authenticated');}
 await role(buyer);await assert.rejects(db.query('select public.print_setup($1,true)',[device]),/администратор/);await assert.rejects(db.query('select public.print_overview($1)',[[]]),/Доступ/);await assert.rejects(db.query('select * from missmaki_guard.gifts'),/permission denied/);
 await role(admin);await db.query('select public.print_setup($1,true)',[device]);
 const gift={message:'С любовью 💚',width:8,height:1,raster:'gA=='};
 for(const fulfillment of ['delivery','pickup'])for(const timing of ['asap','preorder']){
  await role(buyer);const request=randomUUID();const date=(await db.query("select ((now() at time zone 'Europe/Moscow')::date+1)::text d")).rows[0].d;
  const p={name:fulfillment==='pickup'?'':'Тест',phone:fulfillment==='pickup'?'':'1234567890',address:'Тест',area:'Тест',fulfillment,timing,requestedDate:date,requestedTime:'18:30',items:[{sku:'5:0',quantity:1}],subtotal:470,delivery:fulfillment==='pickup'?0:200,total:fulfillment==='pickup'?470:670,comment:''};
  const r=(await db.query('select public.create_order_with_gift($1,$2,$3) r',[request,p,gift])).rows[0].r;
  assert.equal((await db.query('select public.create_order_with_gift($1,$2,$3) r',[request,p,gift])).rows[0].r.id,r.id);
  await assert.rejects(db.query('select public.gift_preview($1)',[r.id]),/Доступ/);
  await role(other);await assert.rejects(db.query('select public.print_payload($1,$2)',[r.id,'gift']),/Доступ/);
  await role(admin);assert.equal((await db.query('select public.gift_preview($1) r',[r.id])).rows[0].r.message,gift.message);
  await db.query('select public.order_status($1,$2,$3,$4)',[r.id,'accepted',15,1]);
  const overview=(await db.query('select public.print_overview($1) r',[[r.id]])).rows[0].r;assert.equal(overview.jobs.length,timing==='preorder'?2:1);
  await db.query('select public.order_status($1,$2,$3,$4)',[r.id,'accepted',30,2]);assert.equal((await db.query('select public.print_overview($1) r',[[r.id]])).rows[0].r.jobs.length,overview.jobs.length);
  await assert.rejects(db.query('select public.print_claim($1)',[randomUUID()]),/основной/);
  const job=overview.jobs.find(j=>j.kind==='gift');const claim=(await db.query('select public.print_claim($1,$2,false) r',[device,job.id])).rows[0].r;assert.equal(claim.id,job.id);assert.equal((await db.query('select public.print_claim($1,$2,false) r',[device,job.id])).rows[0].r,null);
  await db.query('select public.print_result($1,$2,$3)',[claim.id,claim.claim,'sent']);await db.query('select public.print_result($1,$2,$3)',[claim.id,claim.claim,'sent']);
  await db.query('select public.print_retry($1,$2)',[r.id,'gift']);await assert.rejects(db.query('select public.print_retry($1,$2)',[r.id,'gift']),/ожидает/);
  await db.query('select public.order_status($1,$2,$3,$4)',[r.id,'completed',null,3]);await assert.rejects(db.query('select public.gift_preview($1)',[r.id]),/удалён/);await assert.rejects(db.query('select public.print_retry($1,$2)',[r.id,'gift']),/принятому/);
  await db.exec('reset role');const g=(await db.query('select * from missmaki_guard.gifts where order_id=$1',[r.id])).rows[0];assert.equal(g.raster,null);assert.equal(g.message,'');
 }
 await role(buyer);const p={fulfillment:'pickup',timing:'asap',items:[{sku:'5:0',quantity:1}],subtotal:470,delivery:0,total:470};
 for(const g of [{...gift,message:'я'.repeat(201)},{...gift,raster:'gA==',width:576},{message:'',width:0,height:0,raster:''}])await assert.rejects(db.query('select public.create_order_with_gift($1,$2,$3)',[randomUUID(),p,g]));
 // Text only and rejected orders never produce a job. Expiry is denied even before cleanup.
 const r=(await db.query('select public.create_order_with_gift($1,$2,$3) r',[randomUUID(),p,{message:'Только текст',width:0,height:0,raster:''}])).rows[0].r;
 await role(admin);await db.query('select public.order_status($1,$2,$3,$4)',[r.id,'rejected',null,1]);assert.equal((await db.query('select public.print_overview($1) r',[[r.id]])).rows[0].r.jobs.length,0);
 }finally{await db.close();}
});
