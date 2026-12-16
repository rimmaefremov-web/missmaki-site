const {test,expect}=require('@playwright/test');

// Every request stays on the local fixture. No live Auth, order or analytics calls.
async function open(page,surface='site'){
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.hostname!=='127.0.0.1')return route.abort();
  if(url.pathname==='/shared/config.js')return route.fulfill({contentType:'application/javascript',body:'window.MISSMAKI_CONFIG={enabled:false};'});
  return route.continue();
 });
 await page.goto(surface==='kiosk'?'/kiosk.html':'/');
 if(surface==='kiosk'){
  await page.locator('#open-menu').click();
  const frame=page.frameLocator('iframe[title="Меню и оформление заказа MissMaki"]');
  await expect(frame.locator('#menu .menu-cart-control').first()).toBeVisible();await frame.locator('body').evaluate(()=>document.documentElement.style.scrollBehavior='auto');return frame;
 }
 await expect(page.locator('#menu .menu-cart-control').first()).toBeVisible();await page.evaluate(()=>document.documentElement.style.scrollBehavior='auto');return page;
}
// Center controls clear of the existing sticky nav/cart inside kiosk frames.
async function tap(locator){await locator.evaluate(node=>node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));await locator.click();}
const control=(ui,id=1)=>ui.locator(`[data-menu-product="${id}"]`);
const quantity=(ui,id=1)=>control(ui,id).locator('output');
const step=(ui,n,id=1)=>control(ui,id).locator(`[data-step="${n}"]`);

for(const surface of ['site','kiosk']){
 test(`menu counters: ${surface} adds, changes both ways, totals and zero stay synchronized`,async({page})=>{
  const ui=await open(page,surface),first=control(ui),row=ui.locator('#cart .line').first();
  await expect(first.locator('.add')).toBeVisible();await expect(first.locator('.menu-quantity')).toBeHidden();
  await first.locator('.add').click();await expect(quantity(ui)).toHaveText('1');await expect(first.locator('.add')).toBeHidden();
  await step(ui,1).click({clickCount:1});await step(ui,1).click({clickCount:1});
  await expect(quantity(ui)).toHaveText('3');await expect(row).toContainText('× 3');await expect(ui.locator('#total')).toHaveText('Итого: 1 610 ₽');
  await row.locator('button').first().click();await expect(quantity(ui)).toHaveText('2');
  await row.locator('button').last().click();await expect(quantity(ui)).toHaveText('3');
  await step(ui,-1).click();await step(ui,-1).click();await step(ui,-1).click();
  await expect(first.locator('.add')).toBeVisible();await expect(first.locator('.menu-quantity')).toBeHidden();await expect(ui.locator('#cart .line')).toHaveCount(1);await expect(ui.locator('#total')).toHaveText('Итого: 0 ₽');
 });

 test(`menu counters: ${surface} every category, selected variants, sauces, sushi and clear`,async({page})=>{
  test.setTimeout(60000);
  const ui=await open(page,surface);
  for(const category of ['rolls','baked','sets','sushi','extras']){
   const card=ui.locator(`#${category} .item`).first(),widget=card.locator('.menu-cart-control');
   await widget.locator('.add').click();await expect(widget.locator('output')).toHaveText('1');
   await widget.locator('[data-step="1"]').click();await expect(widget.locator('output')).toHaveText('2');
  }
  await ui.locator('body').evaluate(()=>{Object.keys(cart).forEach(key=>delete cart[key]);renderCart();});
  await expect(ui.locator('.menu-quantity:visible')).toHaveCount(0);
  const roll=ui.locator('[data-analytics-product="1"]');
  await control(ui).locator('.add').click();await roll.locator('.choices button').nth(1).click();await expect(control(ui).locator('.add')).toBeVisible();await control(ui).locator('.add').click();await step(ui,1).click();
  await roll.locator('.choices button').first().click();await expect(quantity(ui)).toHaveText('1');await roll.locator('.choices button').nth(1).click();await expect(quantity(ui)).toHaveText('2');
  for(const category of ['sushi','extras']){
   const card=ui.locator(`#${category} .item`).first(),options=card.locator('.choices button');
   // Exercise every actual choice/Add handler without repeatedly scrolling the
   // entire picture-heavy menu. Real touch targets are checked above and below.
   const states=await card.evaluate((_,category)=>{
    const result=[],selector='#'+category+' .item',count=document.querySelector(selector).querySelectorAll('.choices button').length;
    for(let i=0;i<count;i++){
     document.querySelector(selector).querySelectorAll('.choices button')[i].click();
     const widget=document.querySelector(selector).querySelector('.menu-cart-control');widget.querySelector('.add').click();
     result.push({shown:widget.querySelector('output').textContent,stored:cart[widget.dataset.cartKey]?.quantity});
    }
    return result;
   },category);
   expect(states.length).toBe(await options.count());for(const state of states)expect(state).toEqual({shown:'1',stored:1});
   await tap(options.first());await expect(card.locator('output')).toHaveText('1');
  }
  const state=await ui.locator('body').evaluate(()=>({subtotal:totals().subtotal,expected:Object.values(cart).reduce((sum,item)=>sum+item.price*item.quantity,0)}));expect(state.subtotal).toBe(state.expected);
  await ui.locator('body').evaluate(()=>{Object.keys(cart).forEach(key=>delete cart[key]);renderCart();});
  await expect(ui.locator('.menu-quantity:visible')).toHaveCount(0);await expect(ui.locator('#total')).toHaveText('Итого: 0 ₽');
  expect(await ui.locator('body').evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 });

 test(`menu counters: ${surface} rapid initial taps cannot add many; deliberate plus remains immediate`,async({page})=>{
  // Measure the intended tap spacing, not CPU scheduling delays from parallel
  // browser/SQL tests. Leave real browser timers and splash transitions intact.
  await page.addInitScript(()=>{window.__menuTapClock=0;Object.defineProperty(performance,'now',{configurable:true,value:()=>window.__menuTapClock});});
  const ui=await open(page,surface),first=control(ui);
  // Tap the right edge, where the replacement + will appear on the next tap.
  await first.locator('.add').dblclick({position:{x:140,y:24},delay:60});await expect(quantity(ui)).toHaveText('1');
  await first.locator('.add').evaluate(button=>{for(let i=0;i<20;i++)button.click();});await expect(quantity(ui)).toHaveText('1');
  await ui.locator('body').evaluate(()=>{window.__menuTapClock+=470;});
  await step(ui,1).click();await step(ui,1).click();await step(ui,1).click();await expect(quantity(ui)).toHaveText('4');
  await ui.locator('body').evaluate(()=>{change('1:0',-4);});
  // A normal center Add followed immediately by a deliberate + is never throttled.
  await first.locator('.add').click();await step(ui,1).click();await expect(quantity(ui)).toHaveText('2');
  await step(ui,-1).dblclick({delay:60});await expect(first.locator('.add')).toBeVisible();
  await first.locator('.add').click();await step(ui,-1).dblclick({delay:60});await expect(first.locator('.add')).toBeVisible();
  await first.locator('.add').click();
  const size=await step(ui,1).boundingBox();expect(size.width).toBeGreaterThanOrEqual(48);expect(size.height).toBeGreaterThanOrEqual(48);
  expect(await quantity(ui).evaluate(node=>parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(22);
 });
}

test('menu counters: keyboard repeat does not hit plus and history repeat synchronizes the selected variant',async({page})=>{
 await open(page);await control(page).locator('.add').focus();await page.keyboard.press('Enter');await page.keyboard.press('Enter');await expect(quantity(page)).toHaveText('1');
 await step(page,1).focus();await page.keyboard.press('Enter');await page.keyboard.press('Enter');await expect(quantity(page)).toHaveText('3');
 await page.evaluate(()=>MMOrderHistory.record({number:700,createdAt:'2026-12-01T14:00:00Z',fulfillment:'pickup',timing:'asap',delivery:0,total:940,items:[{sku:'5:0',price:470,quantity:2}]}));
 await page.getByRole('button',{name:'История заказов',exact:true}).click();await page.getByRole('button',{name:'Повторить заказ',exact:true}).click();await expect(quantity(page)).toHaveText('5');await expect(page.locator('#cart')).toContainText('× 5');
});
