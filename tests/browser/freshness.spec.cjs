const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
test.use({timezoneId:'Europe/Moscow'});
async function open(page){
 const state={newer:false,navigations:0,heads:0};
 await page.clock.install({time:new Date('2030-01-02T12:00:00Z')});
 await page.route('**/*',route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.hostname!=='127.0.0.1')return route.abort();
  if(request.method()==='HEAD'&&url.pathname==='/index.html'){
   state.heads++;const modified=state.newer?new Date('2035-01-01T10:00:00Z'):new Date(fs.statSync('index.html').mtimeMs);
   return route.fulfill({status:200,headers:{'Last-Modified':modified.toUTCString()}});
  }
  if(request.isNavigationRequest())state.navigations++;
  if(url.pathname==='/shared/config.js')return route.fulfill({contentType:'application/javascript',body:'window.MISSMAKI_CONFIG={enabled:false,deploymentMode:"test"}'});
  return route.continue();
 });
 await page.goto('/');await page.locator('#menu .item').first().waitFor();return state;
}
test('freshness: idle client revalidates in UTC+3 and safely receives a new document without clearing storage',async({page})=>{
 const state=await open(page);await page.evaluate(()=>localStorage.setItem('mm-version-fixture','preserve'));state.newer=true;
 const navigation=page.waitForEvent('framenavigated',f=>f===page.mainFrame());
 await page.clock.runFor(35001);await navigation;await page.locator('#menu .item').first().waitFor();
 expect(state.heads).toBe(1);expect(state.navigations).toBe(2);expect(await page.evaluate(()=>localStorage.getItem('mm-version-fixture'))).toBe('preserve');
});
test('freshness: cart and confirmation stay visible when a newer release is available',async({page})=>{
 const state=await open(page);state.newer=true;await page.evaluate(()=>add(1));await page.clock.runFor(35001);
 expect(state.navigations).toBe(1);expect(state.heads).toBe(0);expect(await page.evaluate(()=>cart['1:0'].quantity)).toBe(1);
 await page.evaluate(()=>{for(const key of Object.keys(cart))change(key,-cart[key].quantity);document.getElementById('status').classList.add('order-screen');document.getElementById('status').textContent='Подтверждение сохраняется';});
 await page.clock.runFor(300001);expect(state.navigations).toBe(1);expect(state.heads).toBe(0);await expect(page.locator('#status')).toHaveText('Подтверждение сохраняется');
});
