const {test,expect}=require('@playwright/test');
test('staff pages refuse framed execution without contacting the backend or activating printer',async({page})=>{
 await page.route('**/shared/config.js',r=>r.fulfill({contentType:'application/javascript',body:'window.MISSMAKI_CONFIG={enabled:false};'}));
 await page.goto('/terms.html');
 for(const path of ['/kitchen/','/kitchen/backup.html','/kitchen/printer-test.html']){
  await page.evaluate(path=>{document.querySelector('iframe')?.remove();const f=document.createElement('iframe');f.src=path;document.body.append(f);},path);
  const frame=page.frameLocator('iframe');await expect(frame.locator('html')).toHaveAttribute('hidden','');
  expect(await page.frames().find(f=>f!==page.mainFrame()).evaluate(()=>window.MMPrinting===undefined)).toBe(true);
 }
});
