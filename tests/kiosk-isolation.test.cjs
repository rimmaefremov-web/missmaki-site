const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{randomUUID}=require('node:crypto'),{PGlite}=require('@electric-sql/pglite');

test('six separate kiosk customers can order within ten minutes; retries converge and rows remain isolated',async()=>{
 const db=new PGlite();try{
  await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;create publication supabase_realtime;");
  for(const name of ['001_kitchen.sql','002_catalog.sql','005_submission_budgets.sql','007_backup_and_test_records.sql','008_pickup_cells.sql','009_optional_pickup_contacts.sql','010_flexible_phone.sql','013_preorder_lead_time.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+name,'utf8').replace("tm=now() at time zone 'Europe/Moscow';","tm=date_trunc('day',now() at time zone 'Europe/Moscow')+interval '15 hours';"));
  for(let n=0;n<6;n++){
   await db.exec('reset role');const uid=randomUUID(),request=randomUUID();await db.query('insert into auth.users values($1)',[uid]);await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);await db.exec('set role authenticated');
   const payload={clientIntent:randomUUID(),fulfillment:'pickup',timing:'asap',items:[{sku:'5:0',quantity:1}],subtotal:470,delivery:0,total:470,comment:''};
   const saved=(await db.query('select public.create_order($1,$2) r',[request,payload])).rows[0].r;
   assert.equal((await db.query('select public.create_order($1,$2) r',[request,payload])).rows[0].r.id,saved.id);
   assert.equal((await db.query('select count(*)::int n from public.orders')).rows[0].n,1);
  }
  await db.exec('reset role');assert.equal((await db.query('select count(*)::int n from public.orders')).rows[0].n,6);
  const definition=(await db.query("select pg_get_functiondef('public.create_order(uuid,jsonb)'::regprocedure) body")).rows[0].body;assert(definition.includes(">=5 then raise exception"));
  await db.exec('set role anon');await assert.rejects(db.query('select public.create_order($1,$2)',[randomUUID(),{}]),/permission denied/);
 }finally{await db.close();}
});
