const {test,expect}=require('./existing-checkout-fixture.cjs');
async function setup(context){
 await context.route(/https:\/\/[^/]*(tatnet\.cloud|yandex\.ru|yandex\.net|yastatic\.net)(\/|$)/,r=>r.abort());
 await context.route('**/shared/config.js',r=>r.fulfill({contentType:'application/javascript',body:"window.MISSMAKI_CONFIG={enabled:true,supabaseUrl:'https://fixture.example',publishableKey:'FIXTURE_ONLY'}"}));
 await context.route('**/shared/vendor/supabase.js',r=>r.fulfill({contentType:'application/javascript',body:`window.__gift={calls:[],last:null};window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{user:{id:'fixture'}}}})},rpc:async(name,args)=>{if(name==='gift_capabilities')return {data:{version:11,enabled:true}};if(name==='create_order'||name==='create_order_with_gift'){__gift.calls.push({name,args});if(name==='create_order_with_gift'&&!args.p_gift){if(!__gift.last)return {error:{message:'Добавьте подарок заново'}};return {data:{ok:true,id:__gift.last.id,number:999}};}__gift.last={id:args.p_request,number:999,status:'new',...args.p,requested_date:args.p.requestedDate,requested_time:args.p.requestedTime};return {data:{ok:true,id:args.p_request,number:999}};}if(name==='availability')return {data:{ok:true,available:true}};return {data:[]};},from(){const q={select(){return q},eq(){return q},maybeSingle:async()=>({data:__gift.last})};return q},channel(){const c={on(){return c},subscribe(){return c}};return c},removeChannel(){}})};`}));
}
async function form(page,surface){await page.goto(surface==='site'?'/':'/kiosk.html');if(surface==='site'){await expect(page.locator('#mm-gift-banner')).toBeVisible();await page.locator('#mm-gift-banner').click();await expect(page.locator('#mm-gift')).toBeVisible();return page.mainFrame();}await page.locator('#open-menu').click();await expect(page.frameLocator('#menu iframe').locator('#mm-gift')).toBeVisible();return page.frames().find(f=>f.url()==='about:srcdoc');}

async function holdPhotos(f){await f.evaluate(()=>{
 const decode=window.createImageBitmap.bind(window);window.__photoFinishes=[];
 window.createImageBitmap=(blob,options)=>new Promise((resolve,reject)=>__photoFinishes.push(()=>decode(blob,options).then(resolve,reject)));
});}
const fixture='tests/fixtures/gifts/sample.png';

test('gift recovery: removing an unfinished photograph unblocks checkout and ignores its late result',async({page,context})=>{
 await setup(context);const f=await form(page,'site');await holdPhotos(f);
 await f.locator('#mm-gift input[type=file]').setInputFiles(fixture);await expect(f.locator('#mm-gift [role=status]')).toContainText('Готовим');await f.waitForFunction(()=>__photoFinishes.length===1);
 await f.getByRole('button',{name:'Удалить фотографию'}).click();await expect(f.getByRole('button',{name:'Выбрать фотографию'})).toBeEnabled();
 expect(await f.evaluate(async()=>{try{return await MMGift.capture();}catch(e){return e.message;}})).toBe(null);
 await f.evaluate(()=>__photoFinishes[0]());await expect(f.locator('#mm-gift canvas')).toHaveCount(0);
 expect(await f.evaluate(async()=>MMGift.capture())).toBe(null);expect(await f.evaluate(()=>__gift.calls.length)).toBe(0);
});

test('gift recovery: a cancelled decoder cannot unlock or replace a newer photo',async({page,context})=>{
 await setup(context);const f=await form(page,'site');await holdPhotos(f);
 await f.locator('#mm-gift input[type=file]').setInputFiles(fixture);await f.waitForFunction(()=>__photoFinishes.length===1);await f.getByRole('button',{name:'Удалить фотографию'}).click();
 await f.locator('#mm-gift input[type=file]').setInputFiles(fixture);await f.waitForFunction(()=>__photoFinishes.length===2);await f.evaluate(()=>__photoFinishes[0]());
 await expect(f.getByRole('button',{name:'Выбрать фотографию'})).toBeDisabled();
 expect(await f.evaluate(async()=>{try{await MMGift.capture();return 'allowed';}catch(e){return e.message;}})).toContain('обрабатывается');
 await f.evaluate(()=>__photoFinishes[1]());await expect(f.locator('#mm-gift canvas')).toHaveCount(1);await expect(f.getByRole('button',{name:'Выбрать фотографию'})).toBeEnabled();
 await f.getByRole('button',{name:'Добавить подарок к заказу',exact:true}).click();expect(await f.evaluate(async()=>typeof await MMGift.capture())).toBe('string');await f.evaluate(()=>MMGift.release());
});

test('gift recovery: decoding deadline restores the controls without creating a gift or sending an order',async({page,context})=>{
 await page.clock.install();await setup(context);const f=await form(page,'site');await holdPhotos(f);
 await f.locator('#mm-gift input[type=file]').setInputFiles(fixture);await f.waitForFunction(()=>__photoFinishes.length===1);await page.clock.runFor(45001);
 await expect(f.locator('#mm-gift [role=status]')).toContainText('слишком долго');await expect(f.getByRole('button',{name:'Выбрать фотографию'})).toBeEnabled();
 expect(await f.evaluate(async()=>MMGift.capture())).toBe(null);await f.evaluate(()=>__photoFinishes[0]());await expect(f.locator('#mm-gift canvas')).toHaveCount(0);expect(await f.evaluate(()=>__gift.calls.length)).toBe(0);
});

test('gift recovery: stalled HEIC decoder download times out and permits an order without a photo',async({page,context})=>{
 await page.clock.install();await setup(context);await page.route('**/shared/vendor/heic2any.js',()=>{});
 const f=await form(page,'site');await f.evaluate(()=>{window.createImageBitmap=async()=>{throw Error('Unsupported codec fixture');};});
 await f.locator('#mm-gift input[type=file]').setInputFiles('tests/fixtures/gifts/sample.heic');await f.waitForFunction(()=>document.querySelector('script[src$="heic2any.js"]'));
 await page.clock.runFor(20001);await expect(f.locator('#mm-gift [role=status]')).toContainText('Не удалось загрузить обработчик');await expect(f.getByRole('button',{name:'Выбрать фотографию'})).toBeEnabled();
 expect(await f.evaluate(async()=>MMGift.capture())).toBe(null);expect(await f.evaluate(()=>__gift.calls.length)).toBe(0);
});
