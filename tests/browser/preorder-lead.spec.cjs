const {test,expect}=require('@playwright/test');
test.use({timezoneId:'America/Los_Angeles'});
async function open(page,clock,server,surface='site'){
 await page.clock.setFixedTime(new Date(clock));
 await page.route(/https:\/\//,r=>r.abort());
 await page.route('**/shared/config.js',r=>r.fulfill({contentType:'application/javascript',body:"window.MISSMAKI_CONFIG={enabled:true,supabaseUrl:'https://fixture.example',publishableKey:'FIXTURE_ONLY'}"}));
 await page.route('**/shared/vendor/supabase.js',r=>r.fulfill({contentType:'application/javascript',body:`window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{user:{id:'fixture'}}}})},rpc:async(name,args)=>({data:name==='availability'?{ok:true,available:true}:name==='preorder_schedule'?${JSON.stringify(server||[])}:[]})})};`}));
 await page.goto(surface==='kiosk'?'/kiosk.html':'/');
 let frame=page.mainFrame();
 if(surface==='kiosk'){await page.locator('#open-menu').click();await expect(page.frameLocator('#menu iframe').locator('#send')).toBeAttached();frame=page.frames().find(f=>f.url()==='about:srcdoc');}
 await frame.waitForFunction(()=>window.MM&&typeof refreshSlots==='function');
 await frame.evaluate(()=>{document.querySelector('[name=orderTiming][value=preorder]').checked=true;updateTiming();});
 return frame;
}
for(const [clock,first,date] of [['2030-01-02T09:00:00Z','14:00','2030-01-02'],['2030-01-02T12:30:00Z','17:30','2030-01-02'],['2030-01-02T15:15:00Z','20:30','2030-01-02'],['2030-01-02T18:00:00Z','23:00','2030-01-02'],['2030-01-02T18:00:01Z','13:30','2030-01-03']])test('preorder UTC+3 cutoff '+clock,async({page})=>{
 await open(page,clock);await expect(page.locator('#preorder-date')).toHaveValue(date);expect(await page.locator('#preorder-time option').first().getAttribute('value')).toBe(first);await expect(page.locator('#preorder-fields')).toContainText('Предзаказы принимаются минимум за 2 часа до желаемого времени получения');
 for(const method of ['delivery','pickup']){await page.evaluate(method=>{document.querySelector(`[name=fulfillment][value=${method}]`).checked=true;setMethod();refreshSlots();},method);expect(await page.locator('#preorder-time option').first().getAttribute('value')).toBe(first);}
});
test('server schedule hides busy intervals and proposes next available date',async({page})=>{
 await open(page,'2030-01-02T09:00:00Z',{date:'2030-01-03',slots:['14:30','15:00'],leadMinutes:120,serverNow:'2030-01-02T09:00:00Z'});await expect(page.locator('#preorder-date')).toHaveValue('2030-01-03');await expect(page.locator('#preorder-time option')).toHaveText(['14:30','15:00']);
});
test('kiosk uses the same two-hour cutoff and advances to the next day',async({page})=>{
 const frame=await open(page,'2030-01-02T18:00:01Z',null,'kiosk');
 for(const method of ['delivery','pickup']){
  await frame.evaluate(method=>{document.querySelector(`[name=fulfillment][value=${method}]`).checked=true;setMethod();refreshSlots();},method);
  await expect(frame.locator('#preorder-date')).toHaveValue('2030-01-03');
  expect(await frame.locator('#preorder-time option').first().getAttribute('value')).toBe('13:30');
 }
});
