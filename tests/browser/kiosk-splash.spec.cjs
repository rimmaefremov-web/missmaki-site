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

test('kiosk splash: solid black, centered crisp lettering at unchanged scale and no photo request',async({page})=>{
 const photos=[];page.on('request',r=>{if(new URL(r.url()).pathname==='/kiosk/splash.jpg')photos.push(r.url());});
 await open(page);const splash=page.locator('#splash');
 await expect(splash).toHaveCSS('background-color','rgb(0, 0, 0)');await expect(splash).toHaveCSS('background-image','none');
 await expect(splash.locator('img,image')).toHaveCount(0);expect(photos).toEqual([]);
 await expect(splash.locator('.splash-brand')).toHaveText('MISSMAKI');
 await expect(splash.locator('.splash-caption')).toContainText('ПРОВЕДИТЕ ВВЕРХ,');await expect(splash.locator('.splash-caption')).toContainText('ЧТОБЫ ОТКРЫТЬ МЕНЮ');
 // Freeze only the hint movement while measuring the artwork's exact layout.
 await page.addStyleTag({content:'.splash-arrows{animation:none!important}'});
 const layout=await splash.evaluate(node=>{
  const svg=node.querySelector('svg'),box=svg.getBoundingClientRect(),art=node.querySelector('#splash-artwork').getBoundingClientRect(),brand=node.querySelector('.splash-brand').getBoundingClientRect(),caption=node.querySelector('.splash-caption').getBoundingClientRect(),arrows=node.querySelector('.splash-arrows').getBoundingClientRect();
  return {width:innerWidth,height:innerHeight,x:box.x+box.width/2,y:box.y+box.height/2,blockWidth:box.width,blockHeight:box.height,brandX:brand.x+brand.width/2,captionX:caption.x+caption.width/2,arrowsX:arrows.x+arrows.width/2,artX:art.x+art.width/2,artY:art.y+art.height/2,fill:getComputedStyle(node.querySelector('.splash-brand')).fill,curves:node.querySelector('.splash-brand path').getAttribute('d').match(/[CQ]/)!==null};
 });
 const scale=Math.max(layout.width/720,layout.height/1280);
 expect(layout.x).toBeCloseTo(layout.width/2,1);expect(layout.y).toBeCloseTo(layout.height/2,1);
 for(const x of [layout.brandX,layout.captionX,layout.arrowsX])expect(x).toBeCloseTo(layout.width/2,1);
 expect(layout.artX).toBeCloseTo(layout.width/2,1);expect(layout.artY).toBeCloseTo(layout.height/2,1);
 expect(layout.blockWidth).toBeCloseTo(511*scale,0);expect(layout.blockHeight).toBeCloseTo(230*scale,0);expect(layout.fill).toBe('rgb(255, 255, 255)');expect(layout.curves).toBe(true);
 await page.screenshot({path:test.info().outputPath('black-splash.png')});
});

test('kiosk splash: swipe up opens menu with the existing transition',async({page})=>{
 const menu=await open(page),hint=await page.locator('#open-menu').boundingBox(),x=hint.x+hint.width/2,start=hint.y+hint.height/2;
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


test('kiosk splash: arrows animate without changing size and reduced motion is respected',async({page})=>{
 await open(page);const arrows=page.locator('.splash-arrows');await expect(arrows).toHaveCSS('animation-name','kiosk-swipe-hint');
 const motion=await arrows.evaluate(node=>{const animation=node.getAnimations()[0];animation.pause();animation.currentTime=0;const a=node.getBoundingClientRect();animation.currentTime=800;const b=node.getBoundingClientRect();return {up:b.y<a.y,widthA:a.width,widthB:b.width,heightA:a.height,heightB:b.height};});
 expect(motion.up).toBe(true);expect(motion.widthA).toBeCloseTo(motion.widthB,1);expect(motion.heightA).toBeCloseTo(motion.heightB,1);
 await page.emulateMedia({reducedMotion:'reduce'});await expect(arrows).toHaveCSS('animation-name','none');
});
