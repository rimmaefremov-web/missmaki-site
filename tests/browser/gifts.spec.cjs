const {test,expect}=require('@playwright/test');
async function setup(context){
 await context.route(/https:\/\/[^/]*(tatnet\.cloud|yandex\.ru|yandex\.net|yastatic\.net)(\/|$)/,r=>r.abort());
 await context.route('**/shared/config.js',r=>r.fulfill({contentType:'application/javascript',body:"window.MISSMAKI_CONFIG={enabled:true,supabaseUrl:'https://fixture.example',publishableKey:'FIXTURE_ONLY'}"}));
 await context.route('**/shared/vendor/supabase.js',r=>r.fulfill({contentType:'application/javascript',body:`window.__gift={calls:[],last:null};window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{user:{id:'fixture'}}}})},rpc:async(name,args)=>{if(name==='gift_capabilities')return {data:{version:11,enabled:true}};if(name==='create_order'||name==='create_order_with_gift'){__gift.calls.push({name,args});if(name==='create_order_with_gift'&&!args.p_gift){if(!__gift.last)return {error:{message:'Добавьте подарок заново'}};return {data:{ok:true,id:__gift.last.id,number:999}};}__gift.last={id:args.p_request,number:999,status:'new',...args.p,requested_date:args.p.requestedDate,requested_time:args.p.requestedTime};return {data:{ok:true,id:args.p_request,number:999}};}if(name==='availability')return {data:{ok:true,available:true}};return {data:[]};},from(){const q={select(){return q},eq(){return q},maybeSingle:async()=>({data:__gift.last})};return q},channel(){const c={on(){return c},subscribe(){return c}};return c},removeChannel(){}})};`}));
}
async function form(page,surface){await page.goto(surface==='site'?'/':'/kiosk.html');if(surface==='site'){await expect(page.locator('#mm-gift')).toBeVisible();return page.mainFrame();}await page.locator('#open-menu').click();await expect(page.frameLocator('#menu iframe').locator('#mm-gift')).toBeVisible();return page.frames().find(f=>f.url()==='about:srcdoc');}
for(const surface of ['site','kiosk'])for(const kind of ['delivery','pickup'])for(const timing of ['asap','preorder'])test(`gift checkout ${surface} ${kind}/${timing}: atomic gift, privacy, reset and automatic reply`,async({page,context})=>{
 await setup(context);const f=await form(page,surface);
 await f.evaluate(({kind,timing})=>{isOpen=()=>true;add(1);document.querySelector(`input[name=fulfillment][value=${kind}]`).checked=true;setMethod();document.querySelector(`input[name=orderTiming][value=${timing}]`).checked=true;updateTiming();if(timing==='preorder'){document.getElementById('preorder-date').value=new Date(Date.now()+86400000).toISOString().slice(0,10);refreshSlots();document.getElementById('preorder-time').value='18:30';}document.getElementById('name').value='Тест';document.getElementById('phone').value='1234567890';document.getElementById('area').selectedIndex=1;document.getElementById('address').value='Тестовый адрес';updateHours();},{kind,timing});
 await f.locator('#mm-gift textarea').fill('Личное послание 🤍');await f.locator('#mm-gift input[type=file]').setInputFiles('tests/fixtures/gifts/sample.png');await expect(f.locator('#mm-gift canvas')).toBeVisible();
 // A lost response must reuse the same request and retain the gift in memory.
 await f.evaluate(()=>{const rpc=MM.rpc;window.firstGiftRequest=null;MM.rpc=async(name,args)=>{if(name==='create_order_with_gift'&&!window.firstGiftRequest){window.firstGiftRequest=args;throw Error('Тестовая ошибка соединения');}return rpc.call(MM,name,args);};});
 await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('Тестовая ошибка');await expect(f.locator('#mm-gift canvas')).toBeVisible();
 const draft=await f.evaluate(()=>localStorage.getItem('mm-pending-submission'));expect(draft).not.toContain('Личное послание');expect(draft).not.toContain('raster');
 await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');
 const calls=await f.evaluate(()=>__gift.calls);expect(calls).toHaveLength(1);expect(calls[0].name).toBe('create_order_with_gift');expect(calls[0].args.p_request).toBe(await f.evaluate(()=>firstGiftRequest.p_request));expect(calls[0].args.p_gift.message).toBe('Личное послание 🤍');
 await expect(f.locator('#mm-gift textarea')).toHaveValue('');await expect(f.locator('#mm-gift canvas')).toHaveCount(0);await expect(f.locator('#mm-gift input[type=file]')).toHaveValue('');
 await f.evaluate(()=>{__gift.last.status='accepted';__gift.last.minutes=30;document.dispatchEvent(new Event('visibilitychange'));});await expect(f.locator('#status')).toContainText(timing==='preorder'?'ВАШ ПРЕДЗАКАЗ ПРИНЯТ':'ВАШ ЗАКАЗ ПРИНЯТ');
});
test('gift formats: one picture, first frame/page, correct aspect, replacement/removal and bad-file rejection',async({page,context})=>{
 test.setTimeout(90000);await setup(context);const f=await form(page,'site');
 for(const ext of ['jpg','png','webp','bmp','gif','tiff','heic']){
  await f.locator('#mm-gift input[type=file]').setInputFiles('tests/fixtures/gifts/sample.'+ext);
  await expect(f.locator('#mm-gift [role=status]')).toContainText('Фото готово',{timeout:30000});
  expect(await f.locator('#mm-gift canvas').evaluate(c=>[c.width,c.height])).toEqual([576,864]);await expect(f.locator('#mm-gift canvas')).toHaveCount(1);
 }
 await f.locator('#mm-gift input[type=file]').setInputFiles('tests/fixtures/gifts/rotated.tiff');await expect(f.locator('#mm-gift [role=status]')).toContainText('Фото готово');expect(await f.locator('#mm-gift canvas').evaluate(c=>[c.width,c.height])).toEqual([576,384]);
 await f.getByRole('button',{name:'Удалить фотографию'}).click();await expect(f.locator('#mm-gift canvas')).toHaveCount(0);
 await f.locator('#mm-gift input[type=file]').setInputFiles({name:'fake.jpg',mimeType:'image/jpeg',buffer:Buffer.from('<svg onload="alert(1)"></svg>')});await expect(f.locator('#mm-gift [role=status]')).toContainText('не поддерживаемая');
 await f.locator('#mm-gift textarea').fill('💚'.repeat(200));expect(await f.evaluate(async()=>{await MMGift.capture();return MMGift.payload().message.length})).toBe(400);await f.evaluate(()=>MMGift.release());
 await f.locator('#mm-gift textarea').fill('я'.repeat(201));await expect(f.locator('#mm-gift output')).toHaveText('201/200');expect(await f.evaluate(async()=>{try{await MMGift.capture();return ''}catch(e){return e.message}})).toContain('200');
});
test('thermal gift/receipt rendering is raster-only, Cyrillic and emoji never become printer commands',async({page,context})=>{
 await setup(context);await page.goto('/');await page.addScriptTag({url:'/kitchen/printing.js'});
 const result=await page.evaluate(()=>{const c=MMPrinting.receipt({kind:'gift',message:'С любовью 💚\nПриятного дня',width:0,height:0,raster:''});const b=MMPrinting.bytes(c);return {w:c.width,h:c.height,start:Array.from(b.slice(0,5)),end:Array.from(b.slice(-7))};});
 expect(result.w).toBe(576);expect(result.h).toBeGreaterThan(150);expect(result.start).toEqual([27,64,27,97,1]);expect(result.end).toEqual([10,10,10,29,86,66,0]);
});

test('gift lost response: missing in-memory photo resumes same request without creating a plain order',async({page,context})=>{
 await setup(context);const f=await form(page,'site');await f.evaluate(()=>{isOpen=()=>true;add(1);document.querySelector('input[name=fulfillment][value=pickup]').checked=true;setMethod();updateHours();});await f.locator('#mm-gift textarea').fill('Послание');
 await f.evaluate(()=>{const rpc=MM.rpc;let first=true;MM.rpc=async(name,args)=>{const r=await rpc.call(MM,name,args);if(name==='create_order_with_gift'&&first){first=false;throw Error('Ответ потерян после сохранения');}return r;};});
 await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('Ответ потерян');const first=await f.evaluate(()=>__gift.calls[0]);await f.evaluate(()=>MMGift.reset());
 await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');const calls=await f.evaluate(()=>__gift.calls);expect(calls).toHaveLength(2);expect(calls[1].name).toBe('create_order_with_gift');expect(calls[1].args.p_request).toBe(first.args.p_request);expect(calls[1].args.p_gift).toBeNull();
});

test('gift discard after a rejected send retains request ID and can send a plain order safely',async({page,context})=>{
 await setup(context);const f=await form(page,'site');await f.evaluate(()=>{isOpen=()=>true;add(1);document.querySelector('input[name=fulfillment][value=pickup]').checked=true;setMethod();updateHours();});await f.locator('#mm-gift textarea').fill('Послание');
 await f.evaluate(()=>{const rpc=MM.rpc;window.originalGiftRequest=null;MM.rpc=async(name,args)=>{if(name==='create_order_with_gift'&&!originalGiftRequest){originalGiftRequest=args;throw Error('Память подарков заполнена');}return rpc.call(MM,name,args);};});await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('Память подарков заполнена');page.once('dialog',d=>d.accept());await f.getByRole('button',{name:'Убрать подарок из повторной отправки'}).click();await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');const calls=await f.evaluate(()=>__gift.calls);expect(calls).toHaveLength(1);expect(calls[0].name).toBe('create_order');expect(calls[0].args.p_request).toBe(await f.evaluate(()=>originalGiftRequest.p_request));expect(calls[0].args.p.giftFingerprint).toBeUndefined();
});
