const {test,expect}=require('./existing-checkout-fixture.cjs');
async function setup(page,{accepted=false,fulfillment='pickup',timing='asap'}={}){
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await page.addInitScript(({accepted,fulfillment,timing})=>{
  const base=Date.parse('2030-01-02T11:00:00Z'),start=performance.now();
  const serverNow=()=>base+performance.now()-start;
  window.__confirmation={offline:false,calls:[],order:accepted?{number:4827,status:'accepted',fulfillment,timing,minutes:60,pickup_number:fulfillment==='pickup'?3:null,accepted_at:'2030-01-02T10:50:00Z',requested_date:timing==='preorder'?'2030-01-03':null,requested_time:timing==='preorder'?'18:30:00':null,total:470,items:[]}:null};
  const f=window.__confirmation;
  window.__client={auth:{getSession:async()=>({data:{session:{user:{id:'fixture'}}}})},rpc:async(name,args)=>{
   f.calls.push({name,args});if(f.offline)throw Error('Fixture offline');let data=[];
   if(name==='gift_capabilities')data={enabled:false};
   if(name==='preorder_schedule')data={date:'2030-01-03',slots:['18:30'],serverNow:new Date(serverNow()).toISOString(),leadMinutes:120};
   if(name==='availability')data={ok:true,available:true};
   if(name==='customer_order_state'){
    const o=f.order?{...f.order}:null;
    if(o&&o.status==='accepted')o.ready_at=o.timing==='preorder'?new Date(o.requested_date+'T'+o.requested_time.slice(0,5)+':00+03:00').toISOString():new Date(Date.parse(o.accepted_at)+o.minutes*60000).toISOString();
    data={version:14,server_now:new Date(serverNow()).toISOString(),order:o};
   }
   if(name==='create_order'){
    f.order={...args.p,number:4827,status:'new',pickup_number:null,requested_date:args.p.requestedDate,requested_time:args.p.requestedTime};data={ok:true,id:'fixture-id',number:4827};
   }
   return {data,error:null};
  },channel(){const c={on(){return c},subscribe(){return c}};return c},removeChannel(){},from(){throw Error('Timing API must replace the old table read');}};
 },{accepted,fulfillment,timing});
 await page.route('**/shared/config.js',r=>r.fulfill({contentType:'application/javascript',body:"window.MISSMAKI_CONFIG={enabled:true,supabaseUrl:'https://fixture.example',publishableKey:'FIXTURE_ONLY'}"}));
 await page.route('**/shared/vendor/supabase.js',r=>r.fulfill({contentType:'application/javascript',body:'window.supabase={createClient:()=>window.__client};'}));
 if(accepted)await page.addInitScript(()=>localStorage.setItem('missmaki-active-order','11111111-1111-4111-8111-111111111111'));
}
async function surface(page,kiosk=false){
 await page.goto(kiosk?'/kiosk.html':'/');if(!kiosk){await page.waitForFunction(()=>window.MMExtras&&window.MMOrderConfirmation);return page.mainFrame();}
 await page.locator('#open-menu').click();await page.frameLocator('#menu iframe').locator('#send').waitFor();return page.frames().find(x=>x.url()==='about:srcdoc');
}
for(const kiosk of [false,true])for(const fulfillment of ['delivery','pickup'])for(const timing of ['asap','preorder'])test(`customer confirmation: ${kiosk?'kiosk':'site'} ${fulfillment}/${timing} uses the server clock and preserves one checkout`,async({page})=>{
 await page.clock.install({time:new Date('2030-01-02T11:00:00Z')});await setup(page);const f=await surface(page,kiosk);
 await f.waitForFunction(()=>typeof MMOrderScreen==='object');await f.evaluate(({fulfillment,timing})=>{
  isOpen=()=>true;add(1);document.querySelector(`[name=fulfillment][value=${fulfillment}]`).checked=true;setMethod();document.querySelector(`[name=orderTiming][value=${timing}]`).checked=true;updateTiming();
  if(fulfillment==='delivery'){document.getElementById('name').value='Fixture';document.getElementById('phone').value='000 000-00-00';document.getElementById('area').selectedIndex=1;document.getElementById('address').value='Fixture address';}updateHours();
 },{fulfillment,timing});
 if(timing==='preorder'){await f.waitForFunction(()=>document.getElementById('preorder-date').value==='2030-01-03');await expect(f.locator('#preorder-time')).toHaveValue('18:30');}
 await f.locator('#send').press('Enter');await expect(f.locator('#order-confirmation')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');
 await f.evaluate(()=>{const s=__confirmation;s.order.status='accepted';s.order.minutes=60;s.order.accepted_at='2030-01-02T11:00:00Z';s.order.pickup_number=s.order.fulfillment==='pickup'?3:null;document.dispatchEvent(new Event('visibilitychange'));});
 const box=f.locator('#order-confirmation');await expect(box).toContainText('ОРИЕНТИРОВОЧНО К');
 await expect(box.locator('.confirmation-time')).toHaveText(timing==='preorder'?'18:30':'15:00');
 if(fulfillment==='pickup'){await expect(box).toContainText('ЯЧЕЙКА № 3');await expect(box).toContainText('п. Южный, ул. Северная, 16/1');}else{await expect(box).toContainText('ДОСТАВИМ');await expect(box).toContainText('±15 мин');await expect(box).not.toContainText('ЯЧЕЙКА');await expect(box.locator('address')).toHaveCount(0);}
 if(timing==='preorder')await expect(box).toContainText('03.01.2030');
 expect(await f.evaluate(()=>__confirmation.calls.filter(x=>x.name==='create_order').length)).toBe(1);expect(await f.evaluate(()=>__confirmation.calls.some(x=>x.name==='order_status'))).toBe(false);
 expect(await f.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('customer confirmation: reload and wrong device date do not reset the deadline; early completion is immediate',async({page})=>{
 await page.clock.install({time:new Date('2030-01-02T11:00:00Z')});await setup(page,{accepted:true});await surface(page);const box=page.locator('#order-confirmation');await expect(box.locator('.confirmation-time')).toHaveText('14:50');await expect(box.locator('.mm-confirmation-minutes')).toHaveText('50');
 await page.reload();await expect(box.locator('.confirmation-time')).toHaveText('14:50');await expect(box.locator('.mm-confirmation-minutes')).toHaveText('50');
 await page.clock.setSystemTime(new Date('2040-01-01T00:00:00Z'));await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await expect(box.locator('.mm-confirmation-minutes')).toHaveText('50');
 await page.evaluate(()=>{__confirmation.order.status='completed';__confirmation.order.minutes=null;document.dispatchEvent(new Event('visibilitychange'));});await expect(box).toContainText('ВАШ ЗАКАЗ ГОТОВ!');await expect(box.locator('.mm-confirmation-ring')).toHaveCount(0);await expect(box).toContainText('ЯЧЕЙКА № 3');expect(await page.evaluate(()=>__confirmation.calls.some(x=>x.name==='order_status'||x.name==='create_order'))).toBe(false);
});
for(const fulfillment of ['pickup','delivery'])test(`customer confirmation: ${fulfillment} offline expiry stays read-only and reconnects without a duplicate`,async({page})=>{
 await page.clock.install({time:new Date('2030-01-02T11:00:00Z')});await setup(page,{accepted:true,fulfillment});await surface(page);const box=page.locator('#order-confirmation');await expect(box.locator('.mm-confirmation-minutes')).toHaveText('50');
 const reads=await page.evaluate(()=>__confirmation.calls.filter(x=>x.name==='customer_order_state').length);await page.clock.runFor(2000);expect(await page.evaluate(()=>__confirmation.calls.filter(x=>x.name==='customer_order_state').length)-reads).toBeLessThanOrEqual(1);
 await page.evaluate(()=>{__confirmation.offline=true;});await page.clock.fastForward(51*60000);await expect(box.locator('.confirmation-connection')).toBeVisible();
 if(fulfillment==='pickup')await expect(box).toContainText('ВАШ ЗАКАЗ ГОТОВ!');else{await expect(box.locator('.mm-confirmation-minutes')).toHaveText('0');await expect(box).not.toContainText('ВАШ ЗАКАЗ ГОТОВ');}
 expect(await page.evaluate(()=>__confirmation.order.status)).toBe('accepted');
 await page.evaluate(()=>{__confirmation.offline=false;window.dispatchEvent(new Event('online'));});await expect(box.locator('.confirmation-connection')).toBeHidden();expect(await page.evaluate(()=>__confirmation.calls.some(x=>x.name==='order_status'||x.name==='create_order'))).toBe(false);
});
