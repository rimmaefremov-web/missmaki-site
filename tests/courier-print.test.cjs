const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{randomUUID}=require('node:crypto'),{PGlite}=require('@electric-sql/pglite');
const K=require('../kitchen/printing.js');
test('courier model is compact, left-oriented data only and shows document warning only for birthday rolls',()=>{
 const order={number:700,fulfillment:'delivery',area:'Южный',address:'Северная, 10',phone:'+7 900 000-00-00',total:4850,delivery:200,pickup_number:3,payment:'СБП',comment:'Позвонить.\nДополнения подтверждены. Не добавлены: Васаби.',items:[{name:'Филадельфия',quantity:2},{name:'Подарочный ролл: проверить оригинал документа; без подтверждения 500 ₽',quantity:1}]};
 const before=JSON.stringify(order),blocks=K.courierBlocks(order),text=blocks.map(b=>b.text).join('\n');
 assert.deepEqual(blocks.map(b=>b.role),['order','rule','fulfillment','address','phone','rule','comment','document','rule','total']);assert.equal(blocks.at(-2).role,'rule');assert.equal(blocks.at(-1).text,'ИТОГО: 4850 ₽');assert.equal(blocks.find(b=>b.role==='document').text,'ОРИГИНАЛ ДОКУМЕНТА!');
 for(const forbidden of ['Филадельфия','ЯЧЕЙКА','СБП','Дополнения подтверждены','Васаби'])assert(!text.includes(forbidden));assert.equal(JSON.stringify(order),before);
 const empty=K.courierBlocks({...order,items:[],comment:'  '});assert(!empty.some(b=>['comment','document'].includes(b.role)));assert(empty.every(b=>b.role==='rule'||b.text.trim()));
 assert(K.courierBlocks({...order,items:undefined,birthdayGift:true}).some(b=>b.role==='document'));assert.throws(()=>K.courierBlocks({...order,fulfillment:'pickup'}),/доставки/);
});
test('015: staff-only manual courier queue, duplicate protection, old-client isolation and safe reconnect',async()=>{
 const db=new PGlite(),admin=randomUUID(),buyer=randomUUID(),device=randomUUID();
 try{
  await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;create publication supabase_realtime;");
  for(const f of ['001_kitchen.sql','002_catalog.sql','004_review_moderation_idempotency.sql','005_submission_budgets.sql','007_backup_and_test_records.sql','008_pickup_cells.sql','009_optional_pickup_contacts.sql','010_flexible_phone.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+f,'utf8'));
  await db.exec("create schema cron;create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;");
  for(const f of ['011_gifts_printing.sql','012_print_recovery.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+f,'utf8'));
  const migration=fs.readFileSync('supabase/migrations/015_courier_print.sql','utf8');await db.exec(migration);await db.exec(migration);
  for(const u of [admin,buyer])await db.query('insert into auth.users values($1)',[u]);await db.query("insert into public.staff values($1,'admin')",[admin]);
  async function role(u){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);await db.exec('set role authenticated');}
  async function create(fulfillment,timing='asap'){
   await db.exec('reset role');const id=randomUUID();await db.query("insert into public.orders(id,customer_id,request_id,payload,name,phone,address,area,fulfillment,timing,requested_date,requested_time,items,subtotal,delivery,total,comment) values($1,$2,$3,'{}','Тест','1234567890','Адрес','Южный',$4,$5,case when $5='preorder' then current_date+1 else null end,case when $5='preorder' then time '18:30' else null end,'[{\"sku\":\"5:0\",\"name\":\"Филадельфия\",\"quantity\":1,\"price\":470}]',470,200,670,'Комментарий')",[id,buyer,randomUUID(),fulfillment,timing]);
   await role(admin);await db.query('select public.order_status($1,$2,$3,$4)',[id,'accepted',15,1]);return id;
  }
  await db.query('select missmaki_guard.cron_cleanup()');await role(admin);await db.query('select public.print_setup($1,true)',[device]);
  const delivery=await create('delivery'),pickup=await create('pickup'),preorder=await create('delivery','preorder');await db.exec('reset role');
  const before=(await db.query('select * from public.orders order by id')).rows;assert.equal((await db.query("select count(*)::int n from missmaki_guard.print_jobs where kind='courier'")).rows[0].n,0);
  const otherJobs=(await db.query('select * from missmaki_guard.print_jobs order by id')).rows;
  await role(buyer);await assert.rejects(db.query('select public.print_courier($1,$2)',[delivery,randomUUID()]),/Доступ/);
  await db.exec('reset role;set role anon');await assert.rejects(db.query('select public.print_courier($1,$2)',[delivery,randomUUID()]),/permission denied/);
  await role(admin);await assert.rejects(db.query('select public.print_courier($1,$2)',[pickup,randomUUID()]),/недоступна/);
  const request=randomUUID();assert.equal((await db.query('select public.print_courier($1,$2) id',[delivery,request])).rows[0].id,request);await db.query('select public.print_courier($1,$2)',[delivery,request]);assert.equal((await db.query('select public.print_courier($1,$2) id',[delivery,randomUUID()])).rows[0].id,request);
  assert.equal((await db.query('select public.print_claim($1,$2,false) j',[device,request])).rows[0].j,null);
  const claim=(await db.query('select public.print_claim_v2($1,$2,false) j',[device,request])).rows[0].j;assert.equal(claim.payload.kind,'courier');assert.equal(claim.payload.order.total,670);assert(!('items' in claim.payload.order));assert(!('pickup_number' in claim.payload.order));assert(!('payment' in claim.payload.order));
  await db.query('select public.print_defer($1,$2)',[claim.id,claim.claim]);assert.equal((await db.query('select public.print_claim_v2($1,$2,false) j',[device,request])).rows[0].j,null);
  await db.exec('reset role');await db.query("update missmaki_guard.print_jobs set next_attempt_at=now()-interval '1 second' where id=$1",[request]);await role(admin);
  const retry=(await db.query('select public.print_claim_v2($1,$2,false) j',[device,request])).rows[0].j;assert.equal(retry.id,claim.id);await db.query('select public.print_result($1,$2,$3)',[retry.id,retry.claim,'sent']);
  assert.equal((await db.query('select public.print_courier($1,$2) id',[delivery,randomUUID()])).rows[0].id,request);
  await db.exec('reset role');await db.query("update missmaki_guard.print_jobs set created_at=now()-interval '10 seconds' where id=$1",[request]);await role(admin);const repeat=randomUUID();await db.query('select public.print_courier($1,$2)',[delivery,repeat]);
  const pre=randomUUID();await db.query('select public.print_courier($1,$2)',[preorder,pre]);
  await db.exec('reset role');assert.equal((await db.query("select count(*)::int n from missmaki_guard.print_jobs where kind='courier'")).rows[0].n,3);assert.deepEqual((await db.query('select * from public.orders order by id')).rows,before);assert.deepEqual((await db.query("select * from missmaki_guard.print_jobs where kind<>'courier' order by id")).rows,otherJobs);
  await assert.rejects(db.query("insert into missmaki_guard.print_jobs(order_id,kind,automatic) values($1,'courier',true)",[delivery]),/courier_manual_only/);
  await db.exec(migration);assert.equal((await db.query("select count(*)::int n from missmaki_guard.print_jobs where kind='courier'")).rows[0].n,3);
  await db.query("update public.orders set payload='{\"birthdayGift\":true}' where id=$1",[delivery]);await role(admin);assert.equal((await db.query("select public.print_payload($1,'courier') p",[delivery])).rows[0].p.order.birthdayGift,true);
  await db.exec('reset role');await db.query("update public.orders set payload='{}',items=items||'[{\"name\":\"Подарочный ролл: проверить оригинал документа\",\"quantity\":1}]' where id=$1",[delivery]);await role(admin);assert.equal((await db.query("select public.print_payload($1,'courier') p",[delivery])).rows[0].p.order.birthdayGift,true);
  const ordinary=randomUUID();await db.query('select public.print_order($1,$2)',[delivery,ordinary]);const oldTicket=(await db.query('select public.print_claim($1,$2,false) j',[device,ordinary])).rows[0].j;assert.equal(oldTicket.payload.kind,'receipt');await db.query('select public.print_result($1,$2,$3)',[oldTicket.id,oldTicket.claim,'sent']);
  const preorderJob=otherJobs[0];const newTicket=(await db.query('select public.print_claim_v2($1,$2,false) j',[device,preorderJob.id])).rows[0].j;assert.equal(newTicket.payload.kind,'preorder');
 }finally{await db.close();}
});
