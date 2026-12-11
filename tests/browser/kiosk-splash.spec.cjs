const {test,expect}=require('@playwright/test');

async function open(page){
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.hostname!=='127.0.0.1')return route.abort();
  if(url.pathname==='/shared/config.js')return route.fulfill({contentType:'application/javascript',body:'window.MISSMAKI_CONFIG={enabled:false};'});
  return route.continue();
 });
 await page.goto('/kiosk.html');
 return page.frameLocator('iframe[title="Меню и оформление заказа MissMaki"]');
}

test('kiosk splash: solid black, white lettering at original coordinates and no photo request',async({page})=>{
 const photos=[];page.on('request',r=>{if(new URL(r.url()).pathname==='/kiosk/splash.jpg')photos.push(r.url());});
 await open(page);const splash=page.locator('#splash');
 await expect(splash).toHaveCSS('background-color','rgb(0, 0, 0)');await expect(splash).toHaveCSS('background-image','none');
 await expect(splash.locator('img,image')).toHaveCount(0);expect(photos).toEqual([]);
 await expect(splash.locator('.splash-brand')).toHaveText('MISSMAKI');
 await expect(splash.locator('.splash-caption')).toContainText('ПРОВЕДИТЕ ВВЕРХ,');await expect(splash.locator('.splash-caption')).toContainText('ЧТОБЫ ОТКРЫТЬ МЕНЮ');
 const layout=await splash.evaluate(node=>{
  const brand=node.querySelector('.splash-brand'),svg=node.querySelector('svg'),matrix=svg.getScreenCTM(),point=svg.createSVGPoint();point.x=360;point.y=1058;
  const anchor=point.matrixTransform(matrix);return {width:innerWidth,height:innerHeight,x:anchor.x,y:anchor.y,brandWidth:brand.getBoundingClientRect().width,fill:getComputedStyle(brand).fill};
 });
 const scale=Math.max(layout.width/720,layout.height/1280);
 expect(layout.x).toBeCloseTo(layout.width/2,0);expect(layout.y).toBeCloseTo(layout.height-(1280-1058)*scale,0);expect(layout.brandWidth).toBeCloseTo(499*scale,0);expect(layout.fill).toBe('rgb(255, 255, 255)');
 await page.screenshot({path:test.info().outputPath('black-splash.png')});
});

test('kiosk splash: swipe up opens menu with the existing transition',async({page})=>{
 const menu=await open(page),size=page.viewportSize(),x=size.width/2,start=size.height*.85;
 await page.mouse.move(x,start);await page.mouse.down();await page.mouse.move(x,start-100,{steps:5});await page.mouse.up();
 await expect(page.locator('#splash')).toHaveClass('open');await expect(menu.locator('#menu .item').first()).toBeVisible();
 await expect(page.locator('#splash')).toHaveCSS('transition-duration','0.42s');
 await expect(page.locator('#splash')).toHaveCSS('transition-timing-function','ease-in-out');
});

test('kiosk splash: idle returns only with empty cart and no waiting order',async({page})=>{
 await page.clock.install();const menu=await open(page);await page.locator('#open-menu').click();await expect(menu.locator('#cart')).toBeVisible();
 await menu.locator('body').evaluate(()=>add(1));await page.clock.fastForward(125000);await expect(page.locator('#splash')).toHaveClass('open');
 await menu.locator('body').evaluate(()=>{Object.keys(cart).forEach(key=>delete cart[key]);renderCart();document.documentElement.dataset.mmOrderWaiting='true';});
 await page.clock.fastForward(125000);await expect(page.locator('#splash')).toHaveClass('open');
 await menu.locator('body').evaluate(()=>{delete document.documentElement.dataset.mmOrderWaiting;document.body.click();});
 await page.clock.fastForward(125000);await expect(page.locator('#splash')).not.toHaveClass('open');await expect(page.locator('#splash')).toHaveCSS('background-color','rgb(0, 0, 0)');
 expect(await page.locator('#menu').evaluate(n=>n.inert)).toBe(true);
});
