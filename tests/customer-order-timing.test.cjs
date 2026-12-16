const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');const {randomUUID}=require('node:crypto');
test('014 prepared RPC: RLS and explicit owner check, stable stored deadlines, no mutations or contact data',async()=>{
 const db=new PGlite(),a=randomUUID(),b=randomUUID(),staff=randomUUID(),request=randomUUID();
 try{
  await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;create publication supabase_realtime;");
  for(const name of ['001_kitchen.sql','007_backup_and_test_records.sql','008_pickup_cells.sql','014_customer_order_timing.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+name,'utf8'));
  await db.exec(fs.readFileSync('supabase/migrations/014_customer_order_timing.sql','utf8'));
  await db.query('insert into auth.users values($1),($2),($3)',[a,b,staff]);await db.query("insert into public.staff values($1,'admin')",[staff]);
  const rows=[];
  for(const [fulfillment,timing] of [['pickup','asap'],['delivery','asap'],['pickup','preorder'],['delivery','preorder']]){
   const id=randomUUID();rows.push({id,fulfillment,timing});
   await db.query(`insert into public.orders(id,customer_id,request_id,payload,name,phone,address,area,fulfillment,timing,requested_date,requested_time,items,subtotal,delivery,total,comment)
    values($1,$2,$3,'{}','PRIVATE-NAME','PRIVATE-PHONE','PRIVATE-ADDRESS','PRIVATE-AREA',$4,$5,$6,$7,'[]',470,0,470,'PRIVATE-COMMENT')`,[id,a,id,fulfillment,timing,timing==='preorder'?'2030-01-03':null,timing==='preorder'?(fulfillment==='pickup'?'18:30':'19:00'):null]);
   await db.query("select set_config('request.jwt.claim.sub',$1,false)",[staff]);await db.exec('set role authenticated');await db.query("select public.order_status($1,'accepted',60,1)",[id]);await db.exec('reset role');
   await db.query("update public.orders set updated_at='2030-01-02T11:00:00Z' where id=$1",[id]);
  }
  const snapshot=(await db.query('select jsonb_agg(to_jsonb(o)) as r from public.orders o')).rows[0].r;
  async function who(uid,role='authenticated'){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid||'']);await db.exec('set role '+role);}
  for(const {id,fulfillment,timing} of rows){
   await who(a);const r=(await db.query('select public.customer_order_state($1) r',[id])).rows[0].r;
   assert.equal(r.version,14);assert(r.server_now);const state=r.order;
   assert.equal(state.fulfillment,fulfillment);assert.equal(state.timing,timing);assert.equal(Date.parse(state.accepted_at),Date.parse('2030-01-02T11:00:00Z'));
   const expected=timing==='asap'?'2030-01-02T12:00:00Z':fulfillment==='pickup'?'2030-01-03T15:30:00Z':'2030-01-03T16:00:00Z';assert.equal(Date.parse(state.ready_at),Date.parse(expected));
   assert(!JSON.stringify(r).includes('PRIVATE-'));assert(!('customer_id' in state));
   assert.equal((await db.query('select public.customer_order_state($1) r',[id])).rows[0].r.order.ready_at,state.ready_at);
   await who(b);assert.equal((await db.query('select public.customer_order_state($1) r',[id])).rows[0].r.order,null);
   await who(staff);assert.equal((await db.query('select public.customer_order_state($1) r',[id])).rows[0].r.order,null);
  }
  await who(null,'anon');await assert.rejects(db.query('select public.customer_order_state($1)',[request]),/permission denied/);
  await db.exec('reset role');assert.deepEqual((await db.query('select jsonb_agg(to_jsonb(o)) as r from public.orders o')).rows[0].r,snapshot);
  const row=rows[0];await db.query("select set_config('request.jwt.claim.sub',$1,false)",[staff]);await db.exec('set role authenticated');await db.query("select public.order_status($1,'completed',null,2)",[row.id]);await who(a);
  const done=(await db.query('select public.customer_order_state($1) r',[row.id])).rows[0].r.order;assert.equal(done.status,'completed');assert.equal(done.pickup_number,1);assert.equal(done.ready_at,null);
 }finally{await db.close();}
});
