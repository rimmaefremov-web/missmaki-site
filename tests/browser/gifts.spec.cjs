const {test,expect}=require('./existing-checkout-fixture.cjs');
async function setup(context){
 await context.route(/https:\/\/[^/]*(tatnet\.cloud|yandex\.ru|yandex\.net|yastatic\.net)(\/|$)/,r=>r.abort());
 await context.route('**/shared/config.js',r=>r.fulfill({contentType:'application/javascript',body:"window.MISSMAKI_CONFIG={enabled:true,supabaseUrl:'https://fixture.example',publishableKey:'FIXTURE_ONLY'}"}));
 await context.route('**/shared/vendor/supabase.js',r=>r.fulfill({contentType:'application/javascript',body:`window.__gift={calls:[],last:null};window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{user:{id:'fixture'}}}})},rpc:async(name,args)=>{if(name==='gift_capabilities')return {data:{version:11,enabled:true}};if(name==='create_order'||name==='create_order_with_gift'){__gift.calls.push({name,args});if(name==='create_order_with_gift'&&!args.p_gift){if(!__gift.last)return {error:{message:'Добавьте подарок заново'}};return {data:{ok:true,id:__gift.last.id,number:999}};}__gift.last={id:args.p_request,number:999,status:'new',...args.p,requested_date:args.p.requestedDate,requested_time:args.p.requestedTime};return {data:{ok:true,id:args.p_request,number:999}};}if(name==='availability')return {data:{ok:true,available:true}};return {data:[]};},from(){const q={select(){return q},eq(){return q},maybeSingle:async()=>({data:__gift.last})};return q},channel(){const c={on(){return c},subscribe(){return c}};return c},removeChannel(){}})};`}));
}
async function form(page,surface){await page.goto(surface==='site'?'/':'/kiosk.html');if(surface==='site'){await expect(page.locator('#mm-gift-banner')).toBeVisible();await page.locator('#mm-gift-banner').click();await expect(page.locator('#mm-gift')).toBeVisible();return page.mainFrame();}await page.locator('#open-menu').click();await expect(page.frameLocator('#menu iframe').locator('#mm-gift')).toBeVisible();return page.frames().find(f=>f.url()==='about:srcdoc');}
test('gift banner: lazy illustration, explicit confirmation, cancel preserves gift and delete/reset clear it',async({page,context})=>{
 await setup(context);let examples=0;page.on('request',r=>{if(r.url().includes('/gift-promo/example-'))examples++;});
 await page.goto('/');await expect(page.locator('#mm-gift-banner')).toBeVisible();expect(examples).toBe(0);
 expect(await page.locator('#mm-gift-banner').evaluate(n=>n.nextElementSibling.id)).toBe('send');
 await page.locator('#mm-gift-banner').click();await expect(page.locator('#mm-gift-dialog')).toBeVisible();await expect.poll(()=>examples).toBe(1);
 await page.locator('#mm-gift textarea').fill('Первый подарок ♡');await page.getByRole('button',{name:'Добавить подарок к заказу',exact:true}).click();
 await expect(page.locator('#mm-gift-banner')).toContainText('✓ Ваш подарок добавлен');
 const first=await page.evaluate(async()=>{const hash=await MMGift.capture();MMGift.release();return hash;});
 await page.locator('#mm-gift-banner').click();await page.locator('#mm-gift textarea').fill('Неподтверждённое изменение');await page.getByRole('button',{name:'Закрыть окно подарка'}).click();
 expect(await page.evaluate(async()=>{const hash=await MMGift.capture();MMGift.release();return hash;})).toBe(first);
 await page.locator('#mm-gift-banner').click();await expect(page.locator('#mm-gift textarea')).toHaveValue('Первый подарок ♡');
 await page.locator('#mm-gift textarea').fill('');await page.locator('#mm-gift input[type=file]').setInputFiles('tests/fixtures/gifts/sample.png');await expect(page.locator('#mm-gift canvas')).toBeVisible();await page.getByRole('button',{name:'Добавить подарок к заказу',exact:true}).click();
 const added=await page.evaluate(async()=>{await MMGift.capture();MMGift.release();return MMGift.payload();});expect(added.raster).not.toBe('');
 await page.locator('#mm-gift-banner').click();await page.getByRole('button',{name:'Удалить фотографию',exact:true}).click();await page.keyboard.press('Escape');
 await page.locator('#mm-gift-banner').click();await expect(page.locator('#mm-gift canvas')).toHaveCount(1);await expect(page.locator('#mm-gift textarea')).toHaveValue(added.message);
 expect(await page.locator('#mm-gift-dialog').evaluate(n=>n.scrollWidth<=n.clientWidth)).toBe(true);
 await page.getByRole('button',{name:'Удалить подарок',exact:true}).click();await expect(page.locator('#mm-gift-banner')).toContainText('Ваше фото — бесплатно!');expect(await page.evaluate(()=>MMGift.capture())).toBe(null);
 await page.locator('#mm-gift-banner').click();await page.locator('#mm-gift textarea').fill('Новый подарок');await page.getByRole('button',{name:'Добавить подарок к заказу',exact:true}).click();
 await page.evaluate(()=>MMGift.reset());await expect(page.locator('#mm-gift-banner')).toContainText('Ваше фото — бесплатно!');expect(await page.evaluate(()=>MMGift.capture())).toBe(null);expect(examples).toBe(1);expect(await page.evaluate(()=>__gift.calls.length)).toBe(0);
});
for(const surface of ['site'])for(const kind of ['delivery','pickup'])for(const timing of ['asap','preorder'])test(`gift checkout ${surface} ${kind}/${timing}: atomic gift, privacy, reset and automatic reply`,async({page,context})=>{
 await setup(context);const f=await form(page,surface);
 await expect(f.locator('#mm-gift-title')).toHaveText('Добавьте своё фото к заказу — бесплатно!');await expect(f.locator('#mm-gift')).toContainText('Абсолютно бесплатно. Один подарок к заказу');expect(await f.locator('#mm-gift-banner').evaluate(n=>n.nextElementSibling?.id)).toBe('send');
 await f.evaluate(({kind,timing})=>{isOpen=()=>true;add(1);document.querySelector(`input[name=fulfillment][value=${kind}]`).checked=true;setMethod();document.querySelector(`input[name=orderTiming][value=${timing}]`).checked=true;updateTiming();if(timing==='preorder'){document.getElementById('preorder-date').value=new Date(Date.now()+86400000).toISOString().slice(0,10);refreshSlots();document.getElementById('preorder-time').value='18:30';}document.getElementById('name').value='Тест';document.getElementById('phone').value='1234567890';document.getElementById('area').selectedIndex=1;document.getElementById('address').value='Тестовый адрес';updateHours();},{kind,timing});
 await f.locator('#mm-gift textarea').fill('Личное послание 🤍');await f.locator('#mm-gift input[type=file]').setInputFiles('tests/fixtures/gifts/sample.png');await expect(f.locator('#mm-gift canvas')).toBeVisible();await f.getByRole('button',{name:'Добавить подарок к заказу',exact:true}).click();
 // A lost response must reuse the same request and retain the gift in memory.
 await f.evaluate(()=>{const rpc=MM.rpc;window.firstGiftRequest=null;MM.rpc=async(name,args)=>{if(name==='create_order_with_gift'&&!window.firstGiftRequest){window.firstGiftRequest=args;throw Error('Тестовая ошибка соединения');}return rpc.call(MM,name,args);};});
 await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('Тестовая ошибка');await expect(f.locator('#mm-gift canvas')).toHaveCount(1);await expect(f.locator('#mm-gift-banner')).toContainText('Ваш подарок добавлен');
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
 await f.locator('#mm-gift textarea').fill('💚'.repeat(200));await f.getByRole('button',{name:'Добавить подарок к заказу',exact:true}).click();expect(await f.evaluate(async()=>{await MMGift.capture();return MMGift.payload().message.length})).toBe(400);await f.evaluate(()=>MMGift.release());
 await f.locator('#mm-gift-banner').click();await f.locator('#mm-gift textarea').fill('я'.repeat(201));await expect(f.locator('#mm-gift output')).toHaveText('201/200');await f.getByRole('button',{name:'Добавить подарок к заказу',exact:true}).click();await expect(f.locator('#mm-gift [role=status]')).toContainText('200');await expect(f.locator('#mm-gift-dialog')).toBeVisible();
});
test('thermal gift/receipt rendering is raster-only, Cyrillic and emoji never become printer commands',async({page,context})=>{
 await setup(context);await page.goto('/');await page.addScriptTag({url:'/kitchen/printing.js'});
 const result=await page.evaluate(()=>{const c=MMPrinting.receipt({kind:'gift',message:'С любовью 💚\nПриятного дня',width:0,height:0,raster:''});const b=MMPrinting.bytes(c);return {w:c.width,h:c.height,start:Array.from(b.slice(0,5)),end:Array.from(b.slice(-7))};});
 expect(result.w).toBe(576);expect(result.h).toBeGreaterThan(150);expect(result.start).toEqual([27,64,27,97,1]);expect(result.end).toEqual([10,10,10,29,86,66,0]);
});

test('gift lost response: missing in-memory photo resumes same request without creating a plain order',async({page,context})=>{
 await setup(context);const f=await form(page,'site');await f.evaluate(()=>{isOpen=()=>true;add(1);document.querySelector('input[name=fulfillment][value=pickup]').checked=true;setMethod();updateHours();});await f.locator('#mm-gift textarea').fill('Послание');await f.getByRole('button',{name:'Добавить подарок к заказу',exact:true}).click();
 await f.evaluate(()=>{const rpc=MM.rpc;let first=true;MM.rpc=async(name,args)=>{const r=await rpc.call(MM,name,args);if(name==='create_order_with_gift'&&first){first=false;throw Error('Ответ потерян после сохранения');}return r;};});
 await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('Ответ потерян');const first=await f.evaluate(()=>__gift.calls[0]);await f.evaluate(()=>MMGift.reset());
 await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');const calls=await f.evaluate(()=>__gift.calls);expect(calls).toHaveLength(2);expect(calls[1].name).toBe('create_order_with_gift');expect(calls[1].args.p_request).toBe(first.args.p_request);expect(calls[1].args.p_gift).toBeNull();
});

test('gift discard after a rejected send retains request ID and can send a plain order safely',async({page,context})=>{
 await setup(context);const f=await form(page,'site');await f.evaluate(()=>{isOpen=()=>true;add(1);document.querySelector('input[name=fulfillment][value=pickup]').checked=true;setMethod();updateHours();});await f.locator('#mm-gift textarea').fill('Послание');await f.getByRole('button',{name:'Добавить подарок к заказу',exact:true}).click();
 await f.evaluate(()=>{const rpc=MM.rpc;window.originalGiftRequest=null;MM.rpc=async(name,args)=>{if(name==='create_order_with_gift'&&!originalGiftRequest){originalGiftRequest=args;throw Error('Память подарков заполнена');}return rpc.call(MM,name,args);};});await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('Память подарков заполнена');page.once('dialog',d=>d.accept());await f.getByRole('button',{name:'Убрать подарок из повторной отправки'}).click();await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');const calls=await f.evaluate(()=>__gift.calls);expect(calls).toHaveLength(1);expect(calls[0].name).toBe('create_order');expect(calls[0].args.p_request).toBe(await f.evaluate(()=>originalGiftRequest.p_request));expect(calls[0].args.p.giftFingerprint).toBeUndefined();
});
for(const failure of [false,true])test(`native print ${failure?'failure':'handoff'}: one claim, no physical-success claim and no automatic resend`,async({page,context})=>{
 await setup(context);await page.goto('/');await page.evaluate(({failure})=>{document.body.append(Object.assign(document.createElement('div'),{className:'tools'}));window.__printer={sends:0,results:[],claimed:false};window.MissMakiPrinter={deviceId:()=> '11111111-1111-4111-8111-111111111111',send(id,claim,data){__printer.sends++;__printer.data=data;if(failure)throw Error('Network failed');}};const rpc=MM.rpc;MM.rpc=async(name,args)=>{if(name==='gift_capabilities')return {version:11,enabled:false,printingEnabled:true};if(name==='print_overview')return {gifts:[],jobs:[]};if(name==='print_claim'){if(__printer.claimed)return null;__printer.claimed=true;return {id:'22222222-2222-4222-8222-222222222222',claim:'33333333-3333-4333-8333-333333333333',payload:{kind:'gift',message:'Тест',raster:'',width:0,height:0}};}if(name==='print_result'){__printer.results.push(args);return;}return rpc.call(MM,name,args);};},{failure});await page.addScriptTag({url:'/kitchen/printing.js'});
 await page.evaluate(()=>MMPrinting.refresh([{id:'44444444-4444-4444-8444-444444444444'}]));expect(await page.evaluate(()=>__printer.sends)).toBe(1);
 if(!failure){await page.evaluate(()=>MMPrinting.nativeResult('22222222-2222-4222-8222-222222222222','wrong',true));expect(await page.evaluate(()=>__printer.results.length)).toBe(0);await page.evaluate(()=>MMPrinting.nativeResult('22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333',true));}
 expect(await page.evaluate(()=>__printer.results.map(r=>r.p_status))).toEqual([failure?'unknown':'sent']);await page.evaluate(()=>MMPrinting.refresh([{id:'44444444-4444-4444-8444-444444444444'}]));expect(await page.evaluate(()=>__printer.sends)).toBe(1);
});

test('gift order identification: persistent badge without packing action, status and numbered receipt',async({page,context})=>{
 await setup(context);await page.goto('/');
 await page.evaluate(()=>{
  window.__packing={photo:true,message:true,packed:false,deleted:false};window.__packError=false;
  const rpc=MM.rpc;MM.rpc=async(name,args)=>{
   if(name==='gift_capabilities')return {version:11,enabled:true};
   if(name==='print_overview')return {gifts:[{order_id:'gift-order',...__packing}],jobs:[{order_id:'gift-order',kind:'gift',status:'sent'}]};
   if(name==='gift_set_packed'){if(__packError)throw Error('Нет соединения. Повторите попытку');__packing.packed=args.p_packed;return args.p_packed;}
   return rpc.call(MM,name,args);
  };
 });await page.addScriptTag({url:'/kitchen/printing.js'});
 const draw=async status=>page.evaluate(async status=>{await MMPrinting.refresh([{id:'gift-order'}]);document.querySelector('#packing-card')?.remove();const card=document.createElement('article');card.id='packing-card';MMPrinting.decorate({id:'gift-order',status,timing:'asap'},card);document.body.append(card);},status);
 await draw('new');await expect(page.locator('.gift-order-badge')).toContainText('📸 К заказу добавлен подарок!');await expect(page.locator('.gift-order-badge')).toContainText('фотография + послание');await expect(page.getByRole('checkbox',{name:'Подарок вложен в заказ'})).toHaveCount(0);
 await draw('accepted');await expect(page.locator('#packing-card').getByRole('checkbox')).toHaveCount(0);await expect(page.locator('#packing-card')).toContainText('Передано принтеру');await expect(page.getByRole('button',{name:'Повторить печать подарка'})).toBeVisible();
 await draw('completed');await expect(page.locator('.gift-order-badge')).toContainText('К заказу добавлен подарок');
 const printed=await page.evaluate(()=>{const rows=[],original=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(s,...args){rows.push({s,font:this.font});return original.call(this,s,...args);};try{MMPrinting.receipt({kind:'gift',number:731,message:'Для Вас 🤍'});}finally{CanvasRenderingContext2D.prototype.fillText=original;}return rows;});expect(printed.at(-1)).toMatchObject({s:'Заказ №731',font:'20px sans-serif'});
 await page.evaluate(()=>{const c=document.createElement('article');c.id='no-gift';MMPrinting.decorate({id:'ordinary',status:'accepted',timing:'asap'},c);document.body.append(c);});await expect(page.locator('#no-gift .print-info')).toHaveCount(0);
});

for(const kind of ['delivery','pickup'])for(const timing of ['asap','preorder'])test(`kiosk has no gift UI or gift API: ${kind}/${timing}`,async({page,context})=>{
 await setup(context);await page.goto('/kiosk.html');await page.locator('#open-menu').click();await expect(page.frameLocator('#menu iframe').locator('#send')).toBeVisible();const f=page.frames().find(f=>f.url()==='about:srcdoc');
 // The menu paints before deferred checkout scripts; exercise the real guard,
 // rather than catching an unrelated "MM is not defined" during that interval.
 await f.waitForFunction(()=>window.MM?.rpc&&window.MMExtras);
 await expect(f.locator('#mm-gift')).toHaveCount(0);expect(await f.evaluate(()=>typeof MMGift)).toBe('undefined');
 const errors=await f.evaluate(async()=>{const out=[];for(const [name,args] of [['create_order_with_gift',{}],['create_order',{p:{giftFingerprint:'x'}}]])try{await MM.rpc(name,args);out.push('allowed')}catch(e){out.push(e.message)}return out;});expect(errors.every(s=>s.includes('личного устройства'))).toBe(true);
 await f.evaluate(({kind,timing})=>{isOpen=()=>true;add(1);document.querySelector(`input[name=fulfillment][value=${kind}]`).checked=true;setMethod();document.querySelector(`input[name=orderTiming][value=${timing}]`).checked=true;updateTiming();if(timing==='preorder'){document.getElementById('preorder-date').value=new Date(Date.now()+86400000).toISOString().slice(0,10);refreshSlots();document.getElementById('preorder-time').value='18:30';}document.getElementById('name').value='Тест';document.getElementById('phone').value='1234567890';document.getElementById('area').selectedIndex=1;document.getElementById('address').value='Тестовый адрес';updateHours();},{kind,timing});
 await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');expect(await f.evaluate(()=>__gift.calls.map(c=>c.name))).toEqual(['create_order']);
});
