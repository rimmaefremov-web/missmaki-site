const {test,expect}=require('@playwright/test');

async function open(page,surface='site',url='/',disabled=false,early=false,beforeNavigate){
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await page.route('**/shared/config.js',r=>r.fulfill({contentType:'application/javascript',body:disabled?"window.MISSMAKI_CONFIG={enabled:false,deploymentMode:'test'}":"window.MISSMAKI_CONFIG={enabled:true,supabaseUrl:'https://fixture.example',publishableKey:'FIXTURE_ONLY'}"}));
 await page.route('**/shared/vendor/supabase.js',r=>r.fulfill({contentType:'application/javascript',body:`window.__extras={calls:[],fail:false,last:null};window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{user:{id:'fixture'}}}})},rpc:async(name,args)=>{if(name==='gift_capabilities')return {data:{enabled:false}};if(name==='availability')return {data:{ok:true,available:true}};if(name==='create_order'){__extras.calls.push(args);if(__extras.fail)return {error:{message:'Не удалось связаться с сервером'}};__extras.last={...args.p,id:args.p_request,number:701,status:'new',requested_date:args.p.requestedDate,requested_time:args.p.requestedTime};return {data:{ok:true,id:args.p_request,requestId:args.p_request,number:701}};}return {data:[]};},from(){const q={select(){return q},eq(){return q},maybeSingle:async()=>({data:__extras.last})};return q},channel(){const c={on(){return c},subscribe(fn){setTimeout(()=>fn?.('SUBSCRIBED'),0);return c}};return c},removeChannel(){}})};`}));
 await beforeNavigate?.();
 await page.goto(surface==='site'?url:'/kiosk.html',{waitUntil:early?'commit':'load'});let frame=page.mainFrame();
 if(early)return frame;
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

for(const surface of ['site','kiosk']){
 test(`stability: ${surface} timed out authentication cannot submit late and retry keeps intent`,async({page})=>{
  await page.clock.install();const f=await open(page,surface);await fill(f);
  await f.evaluate(()=>{window.__releaseAuth=null;window.__authGate=new Promise(resolve=>__releaseAuth=resolve);MM.client().auth.getSession=()=>__authGate;});
  await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('Подключаемся');
  expect(await f.evaluate(()=>localStorage.getItem('mm-pending-submission'))).toBe(null);
  await page.clock.runFor(16000);await expect(f.locator('#send')).toBeEnabled();await expect(f.locator('#status')).toContainText('Сервер отвечает слишком долго');
  expect(await f.evaluate(()=>Object.keys(cart).length)).toBe(1);expect(await f.evaluate(()=>document.documentElement.dataset.mmOrderWaiting)).not.toBe('true');
  await f.evaluate(()=>__releaseAuth({data:{session:{user:{id:'fixture'}}}}));await page.clock.runFor(3000);expect(await f.evaluate(()=>__extras.calls.length)).toBe(0);
  await f.locator('#send').press('Enter');await f.locator('#mm-extras-confirm').click();await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');expect(await f.evaluate(()=>__extras.calls.length)).toBe(1);
 });
 test(`stability: ${surface} delayed auth preserves DOT preparation and duplicate protection`,async({page})=>{
  const f=await open(page,surface);await fill(f);
  await f.evaluate(()=>{window.__releaseAuth=null;window.__authGate=new Promise(resolve=>__releaseAuth=resolve);MM.client().auth.getSession=()=>__authGate;});
  await f.locator('#send').press('Enter');await expect(f.locator('#send')).toBeDisabled();await expect(f.locator('#status')).toContainText('Подключаемся');await expect(f.locator('#send')).toHaveAttribute('data-mm-preparing','');
  await f.evaluate(()=>updateHours());await expect(f.locator('#send')).toBeDisabled();
  await f.evaluate(()=>{for(let i=0;i<20;i++)document.getElementById('send').click();});
  expect(await f.evaluate(()=>__extras.calls.length)).toBe(0);
  await f.evaluate(()=>__releaseAuth({data:{session:{user:{id:'fixture'}}}}));
  await expect(f.locator('#mm-extras-dialog')).toBeVisible();await f.locator('#mm-extras-confirm').click();
  await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');expect(await f.evaluate(()=>__extras.calls.length)).toBe(1);
 });
 test(`stability: ${surface} failed submit preserves cart, extras choice, exact id and payload`,async({page})=>{
  const f=await open(page,surface);await fill(f,'delivery','preorder');await f.evaluate(()=>__extras.fail=true);
  await f.locator('#send').press('Enter');await f.locator('#mm-extras-confirm').click();await expect(f.locator('#status')).toContainText('Не удалось');await expect(f.locator('#send')).toBeEnabled();
  const first=await f.evaluate(()=>__extras.calls[0]);expect(await f.evaluate(()=>Object.keys(cart).length)).toBe(1);
  await f.evaluate(()=>__extras.fail=false);await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');expect(await f.evaluate(()=>__extras.calls[1])).toEqual(first);
 });
}

test('stability: kiosk keeps the waiting session, rotates only after kitchen reply, never exposes history or gifts',async({page})=>{
 const f=await open(page,'kiosk');await fill(f);await f.locator('#send').press('Enter');await f.locator('#mm-extras-confirm').click();await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');
 await f.evaluate(()=>{window.__oldClient=MM.client();add(1);});await f.locator('#send').press('Enter');expect(await f.evaluate(()=>__extras.calls.length)).toBe(1);expect(await f.evaluate(()=>MM.client()===__oldClient)).toBe(true);
 await f.evaluate(()=>{__extras.last.status='accepted';__extras.last.minutes=15;document.dispatchEvent(new Event('visibilitychange'));});await expect(f.locator('#status')).toContainText('ВАШ ЗАКАЗ ПРИНЯТ');
 await fill(f);await f.locator('#send').press('Enter');await f.locator('#mm-extras-confirm').click();await expect.poll(()=>f.evaluate(()=>__extras.calls.length)).toBe(2);expect(await f.evaluate(()=>MM.client()===__oldClient)).toBe(false);
 expect(await f.evaluate(()=>[localStorage.getItem('mm-basket-v1'),!!document.getElementById('mm-gift'),!!document.getElementById('mm-history-open')])).toEqual([null,false,false]);
});

test('stability: ordinary cart restores quantities with current prices and no personal data',async({page})=>{
 let f=await open(page);await fill(f);await f.evaluate(()=>{add(1);document.getElementById('name').value='DO_NOT_STORE';document.getElementById('phone').value='0123456789';document.getElementById('address').value='DO_NOT_STORE';});
 const saved=await f.evaluate(()=>localStorage.getItem('mm-basket-v1'));expect(saved).not.toContain('DO_NOT_STORE');expect(saved).not.toContain('0123456789');expect(saved).not.toContain('price');
 await page.reload();f=page.mainFrame();await f.waitForFunction(()=>window.MMExtras);expect(await f.evaluate(()=>cart['1:0'].quantity)).toBe(2);expect(await f.evaluate(()=>cart['1:0'].price)).toBe(await f.evaluate(()=>products.find(p=>p.id===1).opts[0][1]));
 await f.evaluate(()=>{for(const key of Object.keys(cart))change(key,-cart[key].quantity);});expect(await f.evaluate(()=>localStorage.getItem('mm-basket-v1'))).toBe(null);
});

test('stability: kiosk waiting screen survives a virtual eight-hour pause and reconnect without another POST',async({page})=>{
 await page.clock.install();const f=await open(page,'kiosk');await fill(f);await f.locator('#send').press('Enter');await f.locator('#mm-extras-confirm').click();await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');
 await f.evaluate(()=>window.__oldClient=MM.client());
 await page.clock.fastForward(8*3600000);await expect(page.locator('#splash')).toHaveClass('open');expect(await f.evaluate(()=>document.documentElement.dataset.mmOrderWaiting)).toBe('true');
 await f.evaluate(()=>{__extras.last.status='accepted';__extras.last.minutes=45;window.dispatchEvent(new Event('online'));});await expect(f.locator('#status')).toContainText('45 минут');
 expect(await f.evaluate(()=>__extras.calls.length)).toBe(1);expect(await f.evaluate(()=>MM.client()===__oldClient)).toBe(true);
});

test('stability: kiosk menu body timeout shows retry and recovers on reconnect',async({page})=>{
 await page.clock.install();await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await page.addInitScript(()=>{const real=fetch;window.__stallMenu=true;window.__menuBodyStarted=false;window.fetch=(url,options)=>__stallMenu&&String(url)===new URL('./',location.href).href?Promise.resolve({ok:true,text:()=>new Promise((_,reject)=>{window.__menuBodyStarted=true;const fail=()=>reject(Error('timeout'));if(options.signal.aborted)fail();else options.signal.addEventListener('abort',fail,{once:true});})}):real(url,options);});
 await page.goto('/kiosk.html');
 // Wait for both fetch headers and the stalled body read before accelerating virtual time.
 // Real fetch rejects body reads even if the signal was already aborted.
 await page.waitForFunction(()=>window.__menuBodyStarted===true);
 await page.clock.runFor(21000);await page.locator('#open-menu').click();await expect(page.getByRole('button',{name:'Не удалось загрузить меню. Повторить'})).toBeVisible();
 await page.evaluate(()=>{__stallMenu=false;window.dispatchEvent(new Event('online'));});await expect(page.frameLocator('#menu iframe').locator('#menu .item').first()).toBeVisible();
});

test('stability: DOT deferred bootstrap retains its loading state and sends once when extras arrive',async({page})=>{
 let release;const gate=new Promise(resolve=>release=resolve);
 try{
  const f=await open(page,'site','/',false,true,()=>page.route('**/shared/checkout-extras.js*',async route=>{await gate;await route.continue();}));
  await f.waitForFunction(()=>window.MMPhone&&typeof submit==='function');await f.evaluate(()=>{isOpen=()=>true;});await fill(f);
  await f.locator('#send').press('Enter');await expect(f.locator('#status')).toContainText('Загружаем оформление');await expect(f.locator('#send')).toBeDisabled();
  await f.evaluate(()=>{updateHours();for(let i=0;i<20;i++)document.getElementById('send').click();});await expect(f.locator('#send')).toBeDisabled();expect(await f.evaluate(()=>__extras.calls.length)).toBe(0);
  release();await expect(f.locator('#mm-extras-dialog')).toBeVisible();await f.locator('#mm-extras-confirm').click();await expect(f.locator('#status')).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');expect(await f.evaluate(()=>__extras.calls.length)).toBe(1);
 }finally{release();}
});
