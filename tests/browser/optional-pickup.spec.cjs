// UI -> existing SDK contract -> real local PostgreSQL functions/RLS. No live database.
const {test,expect}=require('./existing-checkout-fixture.cjs');const {PGlite}=require('@electric-sql/pglite');const fs=require('node:fs');const {randomUUID}=require('node:crypto');
const S='33333333-3333-4333-8333-333333333333';let db,date,queue=Promise.resolve();
function serial(fn){const p=queue.then(fn);queue=p.then(()=>{},()=>{});return p;}
async function role(id){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');}
test.beforeEach(async({context})=>{await context.addInitScript(()=>Object.defineProperty(crypto,'randomUUID',{value:undefined,configurable:true}));});
test.beforeAll(async()=>{
 db=new PGlite();await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;create publication supabase_realtime;");
 for(const file of ['001_kitchen.sql','002_catalog.sql','004_review_moderation_idempotency.sql','007_backup_and_test_records.sql','008_pickup_cells.sql','009_optional_pickup_contacts.sql','010_flexible_phone.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+file,'utf8').replace("tm=now() at time zone 'Europe/Moscow';","tm=date_trunc('day',now() at time zone 'Europe/Moscow')+interval '15 hours';"));
 await db.query('insert into auth.users values($1)',[S]);await db.query("insert into public.staff values($1,'admin')",[S]);date=(await db.query("select ((now() at time zone 'Europe/Moscow')::date+1)::text d")).rows[0].d;
});test.afterAll(()=>db?.close());
async function connect(context,buyer){
 await context.addInitScript(()=>{window.MM_ANALYTICS_TEST=true;localStorage.setItem('mm-analytics-consent-v1',JSON.stringify({value:'accepted',at:Date.now()}));});
 await context.route('https://mc.yandex.ru/metrika/tag.js?id=114705499',r=>r.fulfill({contentType:'application/javascript',body:"window.__ymCalls=[];const q=window.ym?.a||[];window.ym=(...a)=>__ymCalls.push(a);for(const a of q)ym(...a);"}));

 await context.addInitScript(()=>localStorage.setItem('mm-ad-consent-v1',JSON.stringify({value:'accepted',at:Date.now()})));
 await context.route('https://yandex.ru/ads/system/context.js',r=>r.fulfill({contentType:'application/javascript',body:"window.Ya={Context:{AdvManager:{render(o){const n=document.createElement('div');n.textContent='Тестовая реклама';n.style.height='90px';document.getElementById(o.renderTo).append(n);o.onRender();}}}};window.yaContextCb.splice(0).forEach(f=>f());"}));

 await context.exposeFunction('__checkoutRpc',(staff,name,args)=>serial(async()=>{try{await role(staff?S:buyer);if(name==='public_reviews'||name==='my_reviews'){const r=await db.query("select coalesce(jsonb_agg(x),'[]'::jsonb) r from public."+name+'() x');return {data:r.rows[0].r,error:null};}if(!/^[a-z_]+$/.test(name)||Object.keys(args).some(k=>k!=='p'&&!/^p_[a-z_]+$/.test(k)))throw Error('Invalid test RPC');const keys=Object.keys(args);const r=await db.query('select public.'+name+'('+keys.map((k,i)=>k+'=> $'+(i+1)).join(',')+') r',Object.values(args));return {data:r.rows[0].r,error:null};}catch(e){return {data:null,error:{code:e.code,message:e.message}};}}));
 await context.exposeFunction('__checkoutRead',(staff,table,filters,start,end)=>serial(async()=>{try{await role(staff?S:buyer);if(!['orders','reviews','audit'].includes(table))throw Error('Invalid test table');const params=[],parts=[];for(const [k,v] of filters){if(!['id','request_id','status','is_test','entity_id'].includes(k))throw Error('Invalid test filter');params.push(v);parts.push(k+'=$'+params.length);}const r=await db.query('select '+(table==='reviews'?'id,name,rating,body,created_at,status,version,is_test':'*')+' from public.'+table+(parts.length?' where '+parts.join(' and '):'')+' order by created_at limit '+Math.max(0,end-start+1)+' offset '+start,params);return {data:r.rows.map(row=>({...row,...(row.requested_date instanceof Date?{requested_date:row.requested_date.toISOString().slice(0,10)}:{})})),error:null};}catch(e){return {data:null,error:{code:e.code,message:e.message}};}}));
 await context.route('**/shared/config.js',r=>r.fulfill({contentType:'application/javascript',body:"window.MISSMAKI_CONFIG={enabled:true,deploymentProfile:'ru',supabaseUrl:'https://orders.example.com',publishableKey:'TEST_FIXTURE_ONLY'};"}));
 await context.route('**/shared/vendor/supabase.js',r=>r.fulfill({contentType:'application/javascript',body:`window.supabase={createClient:()=>{const staff=location.pathname.startsWith('/kitchen');return {auth:{getSession:async()=>({data:{session:{user:{id:'fixture'}}}}),onAuthStateChange(){},signOut:async()=>({})},rpc:(name,args)=>window.__checkoutRpc(staff,name,args),from(table){let filters=[],start=0,end=99,single=false;const q={select(){return q;},eq(k,v){filters.push([k,v]);return q;},order(){return q;},range(a,b){start=a;end=b;return q;},limit(n){end=n-1;return q;},maybeSingle(){single=true;return q;},then(resolve,reject){return window.__checkoutRead(staff,table,filters,start,end).then(r=>{if(single&&r.data)r.data=r.data[0]||null;return r;}).then(resolve,reject);}};return q;},channel(){const c={on(){return c;},subscribe(f){setTimeout(()=>f('SUBSCRIBED'),0);return c;}};return c;},removeChannel(){}};}};`}));
}
for(const surface of ['site','kiosk'])for(const kind of ['pickup','delivery'])for(const timing of ['asap','preorder'])test(`${surface}: ${kind}/${timing}, contacts, persisted kitchen order and automatic decisions`,async({page,context})=>{
 test.setTimeout(45000);const phoneInput=timing==='preorder'?'000 000-00-00':'+7\u00a0000\u202f000\u201100\u201100';const buyer=randomUUID();await serial(async()=>{await db.exec('reset role');await db.query('insert into auth.users values($1)',[buyer]);});await connect(context,buyer);
 if(surface==='kiosk')await context.addInitScript(()=>{if(window===window.top){
  localStorage.setItem('mm-pending-submission',JSON.stringify({payload:{name:'Предыдущий клиент',phone:'+70001111111'}}));
  localStorage.setItem('missmaki-active-order','old-order');
  sessionStorage.setItem('missmaki-pending-order','old-request');
  localStorage.setItem('mm-kiosk-test-unrelated','keep');
 }});
 await page.goto(surface==='site'?'/':'/kiosk.html');let frame=page.mainFrame();
 if(surface==='kiosk'){await page.locator('#open-menu').click();const loc=page.frameLocator('iframe[title="Меню и оформление заказа MissMaki"]');await expect(loc.locator('#send')).toBeVisible();frame=page.frames().find(f=>f!==page.mainFrame()&&f.url()==='about:srcdoc');}
 if(surface==='kiosk'){
  await expect(frame.locator('#name')).toHaveValue('');
  await expect(frame.locator('#phone')).toHaveAttribute('autocomplete','off');
  expect(await page.evaluate(()=>[localStorage.getItem('mm-pending-submission'),localStorage.getItem('missmaki-active-order'),sessionStorage.getItem('missmaki-pending-order'),localStorage.getItem('mm-kiosk-test-unrelated')])).toEqual([null,null,null,'keep']);
 }
 // Ad painting/rAF must not gate the checkout regression on a busy WebKit host.
 // Dedicated ads tests cover visual margins and layout; here confirm the stub loaded.
 if(surface==='site')await expect(frame.locator('#yandex_rtb_R-A-20513421-1')).toContainText('Тестовая реклама');else await expect(frame.locator('script[src="https://yandex.ru/ads/system/context.js"]')).toHaveCount(0);
 await frame.evaluate(({kind,timing,date})=>{isOpen=()=>true;add(1);document.querySelector(`input[name=fulfillment][value=${kind}]`).checked=true;setMethod();document.querySelector(`input[name=orderTiming][value=${timing}]`).checked=true;updateTiming();if(timing==='preorder'){document.getElementById('preorder-date').value=date;refreshSlots();document.getElementById('preorder-time').value='18:30';}updateHours();if(kind==='delivery'){document.getElementById('area').selectedIndex=1;document.getElementById('address').value='Тестовый адрес';}},{kind,timing,date});
 expect(await frame.locator('#name').getAttribute('aria-required')).toBe(String(kind==='delivery'));expect(await frame.locator('#phone').getAttribute('aria-required')).toBe(String(kind==='delivery'));
 if(kind==='delivery'){await frame.evaluate(()=>checkout());await expect(frame.locator('#phone-error')).toHaveText('Пожалуйста, введите не менее 10 цифр номера телефона');expect(await serial(async()=>{await db.exec('reset role');return (await db.query('select count(*)::int n from public.orders where customer_id=$1',[buyer])).rows[0].n;})).toBe(0);await frame.locator('#name').fill('Клиент');await frame.locator('#phone').fill(phoneInput);}
 if(surface==='kiosk'){
  await frame.locator('#comment').fill('Вымышленный комментарий');
  if(kind==='pickup'){await frame.locator('#name').fill('Клиент');await frame.locator('#phone').fill('+70000000000');}
  await frame.evaluate(()=>{const rpc=MM.rpc;MM.rpc=async function(name,args){
   if(name==='create_order'){MM.rpc=rpc;window.failedRequest=args.p_request;throw Error('Тестовая ошибка отправки');}
   return rpc.call(this,name,args);
  };});
  await frame.locator('#send').press('Enter');
  await expect(frame.locator('#status')).toContainText('Тестовая ошибка отправки');
  await expect(frame.locator('#name')).toHaveValue('Клиент');
  await expect(frame.locator('#phone')).toHaveValue(kind==='delivery'?phoneInput:'+70000000000');
  await expect(frame.locator('#comment')).toHaveValue('Вымышленный комментарий');
  await expect(frame.locator('#cart button')).toHaveCount(2);
  expect(await page.evaluate(()=>localStorage.getItem('mm-pending-submission'))).toBeNull();
 }
 await frame.locator('#send').focus();await frame.locator('#send').press('Enter');await expect(frame.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ ЗАКАЗА.',{timeout:15000});
 if(surface==='kiosk'){
  for(const id of ['name','phone','area','address','comment','preorder-date','preorder-time'])await expect(frame.locator('#'+id)).toHaveValue('');
  await expect(frame.locator('input[name="fulfillment"][value="delivery"]')).toBeChecked();
  await expect(frame.locator('input[name="orderTiming"][value="asap"]')).toBeChecked();
  await expect(frame.locator('#cart button')).toHaveCount(0);
  expect(await frame.evaluate(()=>[localStorage.getItem('mm-pending-submission'),localStorage.getItem('missmaki-active-order'),localStorage.getItem('mm-pickup-intent'),sessionStorage.getItem('missmaki-pending-order')])).toEqual([null,null,null,null]);
 }
 const order=await serial(async()=>{await role(buyer);return (await db.query('select * from public.orders')).rows[0];});expect(order).toBeTruthy();expect(order.name).toBe(kind==='pickup'&&surface==='site'?'':'Клиент');expect(order.phone).toBe(kind==='pickup'?(surface==='site'?'':'+70000000000'):phoneInput);if(surface==='kiosk')expect(order.request_id).toBe(await frame.evaluate(()=>window.failedRequest));if(timing==='preorder'){expect(order.requested_time).toBe('18:30:00');expect(order.requested_date.toISOString().slice(0,10)).toBe(date);}
 if(surface==='site')await expect.poll(()=>frame.evaluate(()=>window.__ymCalls?.filter(x=>x[2]==='mm_order_submitted').length||0)).toBe(1);else await expect(frame.locator('script[src*="mc.yandex.ru/metrika"]')).toHaveCount(0);

 if(surface==='site'){
  const history=await frame.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('mm-order-history-v1:')).map(k=>JSON.parse(localStorage.getItem(k))));expect(history).toHaveLength(1);expect(history[0]).toMatchObject({number:order.number,fulfillment:kind,timing,delivery:Number(order.delivery),total:Number(order.total)});expect(history[0]).not.toHaveProperty('phone');expect(history[0]).not.toHaveProperty('name');expect(history[0]).not.toHaveProperty('address');expect(history[0]).not.toHaveProperty('comment');if(timing==='preorder')expect(history[0]).toMatchObject({requestedDate:date,requestedTime:'18:30'});
 }else{expect(await frame.evaluate(()=>typeof window.MMOrderHistory)).toBe('undefined');await expect(frame.locator('#mm-history-open')).toHaveCount(0);}
 const kitchen=await context.newPage();await kitchen.goto('/kitchen/');const card=kitchen.locator('.card').filter({has:kitchen.getByRole('heading',{name:new RegExp('Заказ №'+order.number+' ·')})});await expect(card).toBeVisible();if(kind==='pickup')await expect(card.locator('a[href^="tel:"]')).toHaveCount(surface==='kiosk'?1:0);
 await card.getByRole('button',{name:timing==='preorder'?'Принять':'15 минут',exact:true}).click();await expect(frame.locator('#status')).toContainText(timing==='preorder'?'ВАШ ПРЕДЗАКАЗ ПРИНЯТ!':'ВАШ ЗАКАЗ ПРИНЯТ!');if(timing==='preorder')await expect(frame.locator('#status')).toContainText('18:30');
 if(surface==='site'){expect(await frame.evaluate(()=>__ymCalls.some(x=>x[2]==='mm_'+(isPreorder()?'preorder_':'')+method()+'_order'))).toBe(true);await expect.poll(()=>frame.evaluate(()=>window.__ymCalls.filter(x=>x[2]==='mm_order_confirmed').length)).toBe(1);const g=await frame.evaluate(()=>__ymCalls.find(x=>x[2]==='mm_order_confirmed')[3]);expect(g.order_price).toBe(Number(order.total));expect(g.payment_status).toBe('not_verified');expect(await frame.evaluate(()=>dataLayer.some(x=>x.ecommerce?.purchase))).toBe(false);}
 await kitchen.getByRole('button',{name:'Принятые',exact:true}).click();await card.getByRole('button',{name:timing==='preorder'?'Отклонить':'ОТКАЗ',exact:true}).click();await expect(frame.locator('#status')).toHaveText('ВАШ ЗАКАЗ НЕ ПРИНЯТ.\nК сожалению, сейчас мы не можем выполнить Ваш заказ. Приносим свои извинения.');
 if(kind==='pickup'&&timing==='asap'){
  await frame.evaluate(()=>add(1));
  if(surface==='kiosk')await frame.locator('input[name="fulfillment"][value="pickup"]').check();
  await frame.locator('#send').focus();await frame.locator('#send').press('Enter');await expect(frame.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ ЗАКАЗА.');
  const next=await serial(async()=>{await role(buyer);return (await db.query('select * from public.orders order by number')).rows;});expect(next).toHaveLength(2);expect(next[1].request_id).not.toBe(order.request_id);
  await kitchen.getByRole('button',{name:'Новые',exact:true}).click();const secondCard=kitchen.locator('.card').filter({has:kitchen.getByRole('heading',{name:new RegExp('Заказ №'+next[1].number+' ·')})});await secondCard.getByRole('button',{name:'ОТКАЗ',exact:true}).click();await expect(frame.locator('#status')).toHaveText('ВАШ ЗАКАЗ НЕ ПРИНЯТ.\nК сожалению, сейчас мы не можем выполнить Ваш заказ. Приносим свои извинения.');
 }
 if(surface==='kiosk'&&kind==='pickup'&&timing==='asap'){
  await page.clock.install();
  // Finish the status panel's smooth scroll before measuring inactivity.
  await frame.evaluate(()=>{document.documentElement.style.scrollBehavior='auto';window.scrollTo({top:scrollY,behavior:'instant'});});
  await page.waitForTimeout(100);
  await page.evaluate(()=>document.dispatchEvent(new Event('keydown')));
  await page.clock.fastForward(119000);
  await expect(page.locator('#splash')).toHaveClass('open');
  await page.clock.fastForward(2000);
  await expect(page.locator('#splash')).not.toHaveClass('open');
  await page.locator('#open-menu').click();
  await expect(page.frameLocator('#menu iframe').locator('#name')).toHaveValue('');
  await expect(page.frameLocator('#menu iframe').locator('#status')).toHaveText('Заказ принят только после подтверждения MissMaki.');
 }
 await kitchen.close();
});

test('analytics failure: blocked counter still permits checkout, persistence and kitchen acceptance',async({page,context})=>{
 const buyer=randomUUID();await serial(async()=>{await db.exec('reset role');await db.query('insert into auth.users values($1)',[buyer]);});await connect(context,buyer);await page.route('https://mc.yandex.ru/metrika/tag.js?id=114705499',r=>r.abort());await page.goto('/');
 await page.evaluate(()=>{isOpen=()=>true;add(1);document.querySelector('input[name=fulfillment][value=pickup]').checked=true;setMethod();updateHours();});await page.locator('#send').focus();await page.locator('#send').press('Enter');await expect(page.locator('#status')).toContainText('ВАШ ЗАКАЗ ОТПРАВЛЕН!',{timeout:15000});
 const saved=await serial(async()=>{await role(buyer);return (await db.query('select * from public.orders')).rows;});expect(saved).toHaveLength(1);const order=saved[0];const kitchen=await context.newPage();await kitchen.goto('/kitchen/');await kitchen.getByRole('button',{name:'15 минут',exact:true}).click();await expect(page.locator('#status')).toContainText('ВАШ ЗАКАЗ ПРИНЯТ!');expect(await page.evaluate(()=>Object.keys(cart).length)).toBe(0);await kitchen.close();
});
