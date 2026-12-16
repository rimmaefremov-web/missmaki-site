const {test,expect}=require('@playwright/test');

async function open(page,surface='site',url='/',disabled=false){
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await page.route('**/shared/config.js',r=>r.fulfill({contentType:'application/javascript',body:disabled?"window.MISSMAKI_CONFIG={enabled:false,deploymentMode:'test'}":"window.MISSMAKI_CONFIG={enabled:true,supabaseUrl:'https://fixture.example',publishableKey:'FIXTURE_ONLY'}"}));
 await page.route('**/shared/vendor/supabase.js',r=>r.fulfill({contentType:'application/javascript',body:`window.__extras={calls:[],fail:false,last:null};window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{user:{id:'fixture'}}}})},rpc:async(name,args)=>{if(name==='gift_capabilities')return {data:{enabled:false}};if(name==='availability')return {data:{ok:true,available:true}};if(name==='create_order'){__extras.calls.push(args);if(__extras.fail)return {error:{message:'Не удалось связаться с сервером'}};__extras.last={...args.p,id:args.p_request,number:701,status:'new',requested_date:args.p.requestedDate,requested_time:args.p.requestedTime};return {data:{ok:true,id:args.p_request,requestId:args.p_request,number:701}};}return {data:[]};},from(){const q={select(){return q},eq(){return q},maybeSingle:async()=>({data:__extras.last})};return q},channel(){const c={on(){return c},subscribe(fn){setTimeout(()=>fn?.('SUBSCRIBED'),0);return c}};return c},removeChannel(){}})};`}));
 await page.goto(surface==='site'?url:'/kiosk.html');let frame=page.mainFrame();
 if(surface==='kiosk'){await page.locator('#open-menu').click();await expect(page.frameLocator('#menu iframe').locator('#send')).toBeVisible();frame=page.frames().find(f=>f.url()==='about:srcdoc');}
 await frame.waitForFunction(disabled=>window.MMExtras && window.MMPhone && (disabled||typeof submit==='function'),disabled);
 await frame.evaluate(()=>{isOpen=()=>true;document.documentElement.style.scrollBehavior='auto';});return frame;
}
async function fill(frame,kind='pickup',timing='asap'){
 await frame.evaluate(({kind,timing})=>{
  if(!Object.keys(cart).length)add(1);
  document.querySelector(`[name=fulfillment][value=${kind}]`).checked=true;setMethod();
  document.querySelector(`[name=orderTiming][value=${timing}]`).checked=true;updateTiming();
  if(timing==='preorder'){document.getElementById('preorder-date').value=new Date(Date.now()+86400000).toISOString().slice(0,10);refreshSlots();document.getElementById('preorder-time').value='18:30';}
  if(kind==='delivery'){document.getElementById('name').value='Проверка';document.getElementById('phone').value='000 000-00-00';document.getElementById('area').selectedIndex=1;document.getElementById('address').value='Локальная проверка';}
  document.getElementById('comment').value='Без лука';updateHours();
 },{kind,timing});
}
const dialog=frame=>frame.locator('#mm-extras-dialog');
const confirm=frame=>frame.locator('#mm-extras-confirm');

for(const surface of ['site','kiosk']){
 for(const ginger of [false,true])test(`checkout extras: ${surface} return remembers selection, edits and failed retries; ginger=${ginger}`,async({page})=>{
  const f=await open(page,surface);await fill(f);await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();
  if(ginger)await dialog(f).getByRole('button',{name:'Увеличить количество: Имбирь',exact:true}).click();
  await f.locator('#mm-extras-back').click();await expect(dialog(f)).not.toBeVisible();expect(await f.evaluate(()=>__extras.calls.length)).toBe(0);
  // Both ordinary quantity edits and changes to extras remain the same order.
  await f.evaluate(ginger=>{add(1);if(ginger){const item=extraOptions().find(x=>x.label==='Имбирь');change(item.key,-1);}const wasabi=extraOptions().find(x=>x.label==='Васаби');add(wasabi.p.id);__extras.fail=true;},ginger);
  await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('Не удалось');await expect(dialog(f)).not.toBeVisible();
  const first=await f.evaluate(()=>__extras.calls[0]);expect(first.p.extrasConfirmation).toMatchObject({shown:true,confirmed:true});expect(first.p.extrasConfirmation.missing.map(x=>x.name).sort()).toEqual(['Соевый соус','Имбирь','Палочки'].sort());expect(first.p.comment).toContain('Не добавлены: Имбирь, Соевый соус, Палочки.');
  await f.locator('#send').press('Enter');await expect.poll(()=>f.evaluate(()=>__extras.calls.length)).toBe(2);expect(await f.evaluate(()=>__extras.calls[1])).toEqual(first);await expect(dialog(f)).not.toBeVisible();
  await f.evaluate(()=>{__extras.fail=false;});await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');expect(await f.evaluate(()=>__extras.calls[2])).toEqual(first);
  if(surface==='kiosk'){await f.evaluate(()=>{__extras.last.status='accepted';__extras.last.minutes=15;document.dispatchEvent(new Event('visibilitychange'));});await expect(f.locator('#status')).toContainText('ВАШ ЗАКАЗ ПРИНЯТ');}
  await fill(f);await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();expect(await f.evaluate(()=>__extras.calls.length)).toBe(3);
 });

 test(`checkout extras: ${surface} empty cart resets the remembered return`,async({page})=>{
  const f=await open(page,surface);await fill(f);await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();await f.locator('#mm-extras-back').click();
  await f.evaluate(()=>{for(const key of Object.keys(cart))change(key,-cart[key].quantity);add(1);});await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();expect(await f.evaluate(()=>__extras.calls.length)).toBe(0);
 });

 test(`checkout extras: ${surface} incidental closure after adding ginger requires a review again`,async({page})=>{
  const f=await open(page,surface);await fill(f);await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();await dialog(f).getByRole('button',{name:'Увеличить количество: Имбирь',exact:true}).click();
  for(const how of ['escape','external','backdrop']){
   if(how==='escape')await page.keyboard.press('Escape');else if(how==='external')await dialog(f).evaluate(n=>n.close());else await page.mouse.click(1,1);
   await expect(dialog(f)).not.toBeVisible();await expect.poll(()=>f.evaluate(()=>extrasReviewBusy)).toBe(false);await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();
   await expect(dialog(f).getByRole('group',{name:'Количество: Имбирь',exact:true}).locator('output')).toHaveText('1');expect(await f.evaluate(()=>__extras.calls.length)).toBe(0);
  }
 });

 test(`checkout extras: ${surface} initially complete extras do not show a dialog`,async({page})=>{
  const f=await open(page,surface);await fill(f);await f.evaluate(()=>{for(const e of extraOptions().filter(e=>e.basic)){if(e.i!==null)selected[e.p.id]=e.i;add(e.p.id);}});
  await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');await expect(dialog(f)).toHaveCount(0);expect(await f.evaluate(()=>__extras.calls[0].p.extrasConfirmation)).toEqual({version:1,shown:false,confirmed:false,missing:[]});
 });

 test(`checkout extras: ${surface} full live catalog, prices, pictures, counts and totals`,async({page})=>{
  const f=await open(page,surface);await fill(f);
  await f.evaluate(()=>{const e=extraOptions().find(x=>x.label==='Соус Унаги');e.p.opts[e.i][1]=73;selected[e.p.id]=e.i;add(e.p.id);add(e.p.id);});
  await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();await expect(dialog(f).locator('h2')).toHaveText('Не забыли дополнения?');
  const catalog=await f.evaluate(()=>extraOptions().map(({key,label,price,portion,photo})=>({key,label,price,portion,photo})));
  expect(catalog).toHaveLength(7);await expect(f.locator('#extras-notice')).toHaveCount(0);
  for(const entry of catalog){const row=dialog(f).locator(`[data-extra-key="${entry.key}"]`);await expect(row.locator('h3')).toHaveText(entry.label);await expect(row.locator('.extras-portion')).toHaveText(entry.portion+' — '+entry.price.toLocaleString('ru-RU')+' ₽');expect(await row.locator('img').getAttribute('src')).toMatch(/^\.\/assets\/extras-popup\/[a-z]+-[a-f0-9]{12}\.webp$/);await expect(row.locator('output')).toHaveText(entry.label==='Соус Унаги'?'2':'0');}
  const row=dialog(f).getByRole('group',{name:'Количество: Соевый соус',exact:true});await row.getByRole('button',{name:'Увеличить',exact:false}).click();await expect(row.locator('output')).toHaveText('1');await expect(f.locator('#cart')).toContainText('Соевый');
  expect(await f.evaluate(()=>__extras.calls.length)).toBe(0);
  const state=await f.evaluate(()=>{const soy=extraOptions().find(x=>x.label==='Соевый соус');change(soy.key,1);return {total:totals().total,key:soy.key};});await expect(row.locator('output')).toHaveText('2');await expect(dialog(f).locator('.extras-total')).toContainText(state.total.toLocaleString('ru-RU'));
  await row.getByRole('button',{name:'Уменьшить',exact:false}).click();await row.getByRole('button',{name:'Уменьшить',exact:false}).click();await expect(row.locator('output')).toHaveText('0');
  const target=await row.locator('button').last().boundingBox();expect(target.width).toBeGreaterThanOrEqual(48);expect(target.height).toBeGreaterThanOrEqual(48);
  await f.locator('#mm-extras-back').click();await expect(dialog(f)).not.toBeVisible();expect(await f.evaluate(()=>__extras.calls.length)).toBe(0);
 });

 test(`checkout extras: ${surface} seven approved popup photos load only on review and never replace menu photographs`,async({page})=>{
  const requested=[];page.on('request',r=>{if(r.url().includes('/assets/extras-popup/'))requested.push(r.url());});
  const f=await open(page,surface);await fill(f);const before=await f.evaluate(()=>({photos:JSON.stringify(approvedPhotos),menu:[...document.querySelectorAll('#menu img')].map(i=>i.getAttribute('src')),catalog:extraOptions().map(x=>({key:x.key,photo:x.photo,price:x.price,portion:x.portion}))}));
  expect(requested).toEqual([]);await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();
  const names={'Палочки':'chopsticks','Васаби':'wasabi','Имбирь':'ginger','Соус Унаги':'unagi','Соус Цезарь':'caesar','Соус Спайси':'spicy','Соевый соус':'soy'},seen=[];
  for(const [label,name] of Object.entries(names)){
   const row=dialog(f).locator('.extras-item').filter({has:f.locator('.extras-name').filter({hasText:new RegExp('^'+label+'$')})}),img=row.locator('img');
   expect(await img.getAttribute('src')).toMatch(new RegExp('^\\./assets/extras-popup/'+name+'-[a-f0-9]{12}\\.webp$'));seen.push(await img.getAttribute('src'));
   const size=await img.evaluate(async n=>{n.loading='eager';await n.decode();return {width:n.naturalWidth,height:n.naturalHeight,fit:getComputedStyle(n).objectFit};});expect(size).toEqual({width:384,height:256,fit:'contain'});
  }
  expect(new Set(seen).size).toBe(7);expect(await f.evaluate(()=>({photos:JSON.stringify(approvedPhotos),menu:[...document.querySelectorAll('#menu img')].map(i=>i.getAttribute('src')),catalog:extraOptions().map(x=>({key:x.key,photo:x.photo,price:x.price,portion:x.portion}))}))).toEqual(before);
  await f.locator('#mm-extras-back').click();expect(await f.evaluate(()=>__extras.calls.length)).toBe(0);
 });

 test(`checkout extras: ${surface} cancel, Escape, external close and repeated send never submit`,async({page})=>{
  const f=await open(page,surface);await fill(f);
  for(const how of ['escape','external','back']){
   await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();
   await f.evaluate(()=>{document.getElementById('send').click();document.getElementById('send').click();});
   await expect(f.locator('dialog[open]')).toHaveCount(1);
   if(how==='escape')await page.keyboard.press('Escape');else if(how==='external')await dialog(f).evaluate(n=>n.close());else await f.locator('#mm-extras-back').click();
   await expect(dialog(f)).not.toBeVisible();await expect.poll(()=>f.evaluate(()=>extrasReviewBusy)).toBe(false);expect(await f.evaluate(()=>__extras.calls.length)).toBe(0);
  }
  expect(await f.evaluate(()=>Object.values(cart).length)).toBe(1);
 });

 test(`checkout extras: ${surface} all four skip dialog; additions inside require explicit confirmation`,async({page})=>{
  const f=await open(page,surface);await fill(f);await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();
  for(const e of await f.evaluate(()=>extraOptions().filter(e=>e.basic).map(e=>({key:e.key}))))await dialog(f).locator(`[data-extra-key="${e.key}"] [data-step="1"]`).click();
  await expect(confirm(f)).toHaveText('Подтвердить дополнения и отправить заказ');expect(await f.evaluate(()=>__extras.calls.length)).toBe(0);
  await f.locator('#mm-extras-back').click();await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');
  const payload=await f.evaluate(()=>__extras.calls[0].p);expect(payload.extrasConfirmation).toEqual({version:1,shown:true,confirmed:true,missing:[]});expect(payload.items).toHaveLength(5);
 });

 for(const kind of ['delivery','pickup'])for(const timing of ['asap','preorder'])test(`checkout extras: ${surface} ${kind}/${timing} explicitly confirms missing and receives kitchen reply`,async({page})=>{
  const f=await open(page,surface);await fill(f,kind,timing);
  const expected=await f.evaluate(()=>({date:document.getElementById('preorder-date').value,total:totals().total}));
  await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();await expect(confirm(f)).toHaveText('Продолжить без недостающих дополнений');await confirm(f).click();await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');
  const calls=await f.evaluate(()=>__extras.calls);expect(calls).toHaveLength(1);const p=calls[0].p;expect(p.fulfillment).toBe(kind);expect(p.timing).toBe(timing);expect(p.total).toBe(expected.total);expect(p.items).toHaveLength(1);expect(p.extrasConfirmation).toMatchObject({version:1,shown:true,confirmed:true});expect(p.extrasConfirmation.missing.map(x=>x.name).sort()).toEqual(['Соевый соус','Имбирь','Васаби','Палочки'].sort());expect(p.comment).toContain('Дополнения подтверждены. Не добавлены:');expect(p.comment).toContain('Без лука');
  if(timing==='preorder'){expect(p.requestedDate).toBe(expected.date);expect(p.requestedTime).toBe('18:30');}
  if(kind==='pickup'){expect(p.name).toBe('');expect(p.phone).toBe('');}
  await f.evaluate(()=>{__extras.last.status='accepted';__extras.last.minutes=30;document.dispatchEvent(new Event('visibilitychange'));});await expect(f.locator('#status')).toContainText(timing==='preorder'?'ВАШ ПРЕДЗАКАЗ ПРИНЯТ!':'ВАШ ЗАКАЗ ПРИНЯТ!');
 });

 test(`birthday compact: ${surface} original photo, complete terms, mobile and kiosk height`,async({page})=>{
  const f=await open(page,surface);await fill(f);const card=f.locator('#birthday-offer');
  for(const viewport of [{width:375,height:667},{width:390,height:844},{width:720,height:1280}]){
   await page.setViewportSize(viewport);await card.scrollIntoViewIfNeeded();
   const box=await card.evaluate(async n=>{
    const picture=n.querySelector('.birthday-picture'),image=n.querySelector('image'),copy=n.querySelector('.birthday-copy'),source=image.getAttribute('href');
    const old=new Image();old.src=source;old.style.cssText='display:block;width:100%;height:100%;min-height:0;max-height:235px;object-fit:contain;border-radius:10px';await old.decode();
    picture.replaceWith(old);const previous=n.getBoundingClientRect(),before=copy.getBoundingClientRect(),oldBox=old.getBoundingClientRect(),oldWidth=Math.min(oldBox.width,oldBox.height*old.naturalWidth/old.naturalHeight);old.replaceWith(picture);
    const a=image.getBoundingClientRect(),b=copy.getBoundingClientRect(),r=n.getBoundingClientRect(),slot=picture.getBoundingClientRect(),matrix=image.getCTM();
    return {h:r.height,vh:innerHeight,imageLeft:a.right<=b.left,full:n.scrollHeight<=n.clientHeight,overflow:document.documentElement.scrollWidth>innerWidth,previousHeight:previous.height,copyX:b.x-before.x,copyY:b.y-before.y,scale:a.height/oldWidth,ratio:a.width/a.height,clockwise:Math.abs(matrix.a)<.001&&matrix.b>0&&matrix.c<0&&Math.abs(matrix.d)<.001,uncropped:a.left>=slot.left-.1&&a.right<=slot.right+.1&&a.top>=slot.top-.1&&a.bottom<=slot.bottom+.1};
   });
   expect(box.h).toBeLessThanOrEqual(box.vh/3+1);expect(box.imageLeft).toBe(true);expect(box.full).toBe(true);expect(box.overflow).toBe(false);expect(box.h).toBeCloseTo(box.previousHeight,1);expect(box.copyX).toBeCloseTo(0,1);expect(box.copyY).toBeCloseTo(0,1);expect(box.clockwise).toBe(true);expect(box.uncropped).toBe(true);expect(box.ratio).toBeCloseTo(758/1536,3);if(viewport.width<=390){expect(box.scale).toBeGreaterThanOrEqual(1.5);expect(box.scale).toBeLessThanOrEqual(2.1);}
  }
  await expect(card).toContainText('1 000 ₽');await expect(card).toContainText('оригинал документа');await expect(card).toContainText('день рождения должен быть сегодня');await expect(card).toContainText('500 ₽');await expect(card).toContainText('200 г');
  page.once('dialog',d=>d.accept());await card.locator('input').click();await expect(card.locator('input')).not.toBeChecked();
  await f.evaluate(()=>{add(1);add(1);});await card.locator('input').check();await expect(card.locator('input')).toBeChecked();await expect(f.locator('#cart')).toContainText('Подарочный ролл');
  await card.screenshot({path:test.info().outputPath('birthday-compact.png')});
 });
}

test('checkout extras: successful send resets review even when additions remain in the cart',async({page})=>{
 const f=await open(page);await fill(f);await f.evaluate(()=>{const original=MM.rpc;window.__postWaiting=false;MM.rpc=async(name,args)=>{if(name==='create_order'){__postWaiting=true;await new Promise(resolve=>{window.__releasePost=resolve;});}return original.call(MM,name,args);};});
 await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();await confirm(f).click();await f.waitForFunction(()=>window.__postWaiting);await f.evaluate(()=>{add(1);__releasePost();});await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');expect(await f.evaluate(()=>cart['1:0'].quantity)).toBe(1);
 await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();expect(await f.evaluate(()=>__extras.calls.length)).toBe(1);
});

test('checkout extras: saved missing extras describe the submitted snapshot during gift preparation',async({page})=>{
 const f=await open(page);await fill(f);await f.evaluate(()=>{window.__giftWaiting=false;window.MMGift={enabled:true,capture:async()=>{__giftWaiting=true;await new Promise(resolve=>{window.__releaseGift=resolve;});return null;},release(){},reset(){}};});
 await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();await confirm(f).click();await f.waitForFunction(()=>window.__giftWaiting);
 await f.evaluate(()=>{const ginger=extraOptions().find(x=>x.label==='Имбирь');add(ginger.p.id);__releaseGift();});await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');
 const p=await f.evaluate(()=>__extras.calls[0].p);expect(p.items).toHaveLength(1);expect(p.extrasConfirmation.missing.map(x=>x.name)).toContain('Имбирь');expect(await f.evaluate(()=>Object.values(cart).map(x=>x.name))).toEqual(['Имбирь']);
 await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();await expect(dialog(f).getByRole('group',{name:'Количество: Имбирь',exact:true}).locator('output')).toHaveText('1');
});

for(const legacy of [false,true])test(`checkout extras: lost response and reload preserve exact request and payload; legacy=${legacy}`,async({page})=>{
 let f=await open(page);await fill(f);await f.evaluate(()=>{add(1);add(1);document.getElementById('birthday-check').checked=true;renderCart();__extras.fail=true;});
 await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();await confirm(f).click();await expect(f.locator('#status')).toContainText('Не удалось');
 let first=await f.evaluate(()=>__extras.calls[0]);
 if(legacy){first=await f.evaluate(async()=>{
  const entry=__extras.calls[0],p=entry.p;p.comment=p.comment.split('\n').filter(l=>!l.startsWith('Дополнения подтверждены.')).join('\n');delete p.extrasConfirmation;
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(p)))),x=>x.toString(16).padStart(2,'0')).join('');
  localStorage.setItem('mm-pending-submission',JSON.stringify({requestId:entry.p_request,payload:p}));sessionStorage.setItem('missmaki-pending-order',JSON.stringify({fingerprint:hash,requestId:entry.p_request}));localStorage.setItem('missmaki-order:'+hash,JSON.stringify({requestId:entry.p_request,createdAt:Date.now(),state:'pending'}));return entry;
 });}
 await page.reload();f=page.mainFrame();await f.waitForFunction(()=>window.MMExtras);await f.evaluate(()=>{isOpen=()=>true;updateHours();});await expect(f.locator('#comment')).toHaveValue('Без лука');
 await f.locator('#send').press('Enter');if(legacy){await expect(dialog(f)).toBeVisible();await confirm(f).click();}
 await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');const second=await f.evaluate(()=>__extras.calls[0]);expect(second.p_request).toBe(first.p_request);expect(second.p).toEqual(first.p);
});

test('checkout extras: native-dialog fallback and next customer must confirm again',async({page})=>{
 const f=await open(page);await fill(f);await page.evaluate(()=>{Object.defineProperty(HTMLDialogElement.prototype,'showModal',{value:undefined});Object.defineProperty(HTMLDialogElement.prototype,'open',{get:()=>undefined});});
 await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();await expect(dialog(f)).toHaveClass('extras-fallback');await page.keyboard.press('Escape');await expect(dialog(f)).not.toBeVisible();
 await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();await confirm(f).click();await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');
 await fill(f);await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();expect(await f.evaluate(()=>__extras.calls.length)).toBe(1);
});

test('checkout extras: adding sauce recalculates the free-delivery threshold immediately',async({page})=>{
 const f=await open(page);await fill(f,'delivery');
 await f.evaluate(()=>{Object.keys(cart).forEach(k=>delete cart[k]);for(const [name,n] of [['Премиум',2],['Филадельфия',2],['Мини-хот',1]])for(let i=0;i<n;i++)add(products.find(p=>p.name===name).id);});
 expect(await f.evaluate(()=>totals())).toEqual({subtotal:2990,delivery:200,total:3190});
 await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();await dialog(f).getByRole('button',{name:'Увеличить количество: Соевый соус',exact:true}).click();
 expect(await f.evaluate(()=>totals())).toEqual({subtotal:3000,delivery:0,total:3000});await expect(dialog(f).locator('.extras-total')).toHaveText('Итого: 3 000 ₽');await expect(f.locator('#total')).toHaveText('Итого: 3 000 ₽');
 await confirm(f).click();await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');expect(await f.evaluate(()=>__extras.calls[0].p.delivery)).toBe(0);
});

test('checkout extras: unavailable review script fails closed with a Russian explanation',async({page})=>{
 await open(page);await page.route('**/shared/checkout-extras.js*',r=>r.abort());await page.reload();const f=page.mainFrame();await f.waitForFunction(()=>window.MMPhone && typeof submit==='function');await f.evaluate(()=>{isOpen=()=>true;});await fill(f);
 await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('Не удалось загрузить проверку дополнений');expect(await f.evaluate(()=>__extras.calls.length)).toBe(0);
});

for(const surface of ['site','kiosk'])test(`checkout extras: test preview ${surface} explains disabled sending without requests or pending orders`,async({page})=>{
 const f=await open(page,surface,'/',true);await fill(f);await f.locator('#send').press('Enter');await expect(dialog(f)).toBeVisible();await confirm(f).click();
 await expect(f.locator('#status')).toHaveText('Это тестовая версия. Отправка заказов на кухню отключена. Заказ не отправлен, корзина сохранена.');
 expect(await f.evaluate(()=>__extras.calls.length)).toBe(0);expect(await f.evaluate(()=>Object.keys(cart).length)).toBe(1);expect(await f.evaluate(()=>[localStorage.getItem('mm-pending-submission'),sessionStorage.getItem('missmaki-pending-order')])).toEqual([null,null]);
 await expect(f.locator('#send')).toBeEnabled();await expect(f.locator('#payment-info')).toBeHidden();
});
