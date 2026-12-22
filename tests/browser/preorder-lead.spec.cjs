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

for(const surface of ['site','kiosk'])for(const [clock,closed,expected] of [
 ['2026-12-30T12:00:00Z',false,'2026-12-30'],
 ['2026-12-31T12:00:00Z',false,'2026-12-31'],
 ['2026-12-31T21:00:00Z',true,'2027-01-03'],
 ['2027-01-01T12:00:00Z',true,'2027-01-03'],
 ['2027-01-02T12:00:00Z',true,'2027-01-03'],
 ['2027-01-03T12:00:00Z',false,'2027-01-03']
])test('New Year '+surface+' '+clock,async({page})=>{
 const frame=await open(page,clock,null,surface);
 const date=frame.locator('#preorder-date'),asap=frame.locator('[name=orderTiming][value=asap]');
 await expect(date).toHaveValue(expected);
 if(closed){
  await expect(asap).toBeDisabled();
  const show=Date.parse(clock)>=Date.parse('2027-01-01T03:00:00Z')&&Date.parse(clock)<Date.parse('2027-01-02T20:00:00Z');
  if(show){await expect(frame.locator('#closed-note')).toBeVisible();await expect(frame.locator('#closed-note')).toContainText('1 и 2 января мы отдыхаем');}else await expect(frame.locator('#closed-note')).toBeHidden();
  await expect(frame.locator('#preorder-time option').first()).toHaveAttribute('value','13:30');
 }else await expect(asap).toBeEnabled();
 // Native dates return after the holiday window; otherwise, the actual selector
 // does not contain either closed day, regardless of the handset's time zone.
 if(await date.evaluate(e=>e.tagName)==='SELECT'){
  const values=await date.locator('option').evaluateAll(ns=>ns.map(n=>n.value));
  for(const d of ['2027-01-01','2027-01-02']){if(d>=clock.slice(0,10)&&values.includes(d))await expect(date.locator('option[value="'+d+'"]')).toBeDisabled();}
  expect(values).toContain('2027-01-03');
  await frame.locator('.holiday-calendar-toggle').click();
  if(!(await frame.locator('.holiday-calendar-grid button[data-date="2027-01-03"]').count()))await frame.getByRole('button',{name:'Следующий месяц'}).click();
  for(const d of ['2027-01-01','2027-01-02']){const btn=frame.locator('.holiday-calendar-grid button[data-date="'+d+'"]');await expect(btn).toBeVisible();await expect(btn).toBeDisabled();await expect(btn).toHaveCSS('background-color','rgb(238, 238, 238)');}
  await frame.locator('.holiday-calendar-grid button[data-date="2027-01-03"]').click();await expect(date).toHaveValue('2027-01-03');
 }
 for(const kind of ['delivery','pickup']){
  await frame.evaluate(kind=>{document.querySelector('[name=fulfillment][value='+kind+']').checked=true;setMethod();refreshSlots();},kind);
  expect(await frame.evaluate(()=>localPreorderSlots('2027-01-01').length+localPreorderSlots('2027-01-02').length)).toBe(0);
 }
});
test('stale server cannot reintroduce a holiday slot',async({page})=>{
 const frame=await open(page,'2026-12-31T12:00:00Z',{date:'2027-01-01',slots:['13:30'],leadMinutes:120,serverNow:'2026-12-31T12:00:00Z'});
 await expect(frame.locator('#preorder-date')).toHaveValue('2027-01-03');
 await expect(frame.locator('#preorder-time option')).toHaveCount(0);
});

for(const [clock,visible] of [['2027-01-01T02:59:59Z',false],['2027-01-01T03:00:00Z',true],['2027-01-02T19:59:59Z',true],['2027-01-02T20:00:00Z',false]])test('New Year notice boundary '+clock,async({page})=>{
 const frame=await open(page,clock);
 for(const id of ['#holiday-note','#closed-note'])if(visible)await expect(frame.locator(id)).toBeVisible();else await expect(frame.locator(id)).toBeHidden();
 await expect(frame.locator('[name=orderTiming][value=asap]')).toBeDisabled();
});
for(const [clock,kind] of [['2027-01-01T04:00:00Z','asap'],['2027-01-02T19:00:00Z','asap'],['2026-12-22T12:00:00Z','preorder']])test('Blocked order exact message '+clock+' '+kind,async({page})=>{
 const frame=await open(page,clock);
 let message;page.once('dialog',async d=>{message=d.message();await d.dismiss();});
 await frame.evaluate(kind=>{window.submit=()=>{throw Error('must never send')};document.querySelector('[name=orderTiming][value='+kind+']').checked=true;if(kind==='preorder')document.getElementById('preorder-date').value='2027-01-01';return checkoutOnce()},kind);
 expect(message).toBe('1 и 2 января MissMaki не работает');await expect(frame.locator('#status')).toHaveText(message);
});
test('Disabled calendar day tap shows holiday message and leaves selection unchanged',async({page})=>{
 const frame=await open(page,'2026-12-31T12:00:00Z');
 const date=frame.locator('#preorder-date'),before=await date.inputValue();
 await frame.locator('.holiday-calendar-toggle').click();
 await frame.getByRole('button',{name:'Следующий месяц'}).click();
 let message;page.once('dialog',async d=>{message=d.message();await d.dismiss()});
 await frame.locator('.holiday-calendar-closed-wrap').first().click();
 expect(message).toBe('1 и 2 января MissMaki не работает');await expect(date).toHaveValue(before);
});
