const {test,expect}=require('@playwright/test');
async function setup(page,slow=false){
 const paths={'index.html':'preview-tools/confirmation.html','demo.js':'preview-tools/confirmation.js','confirmation.css':'preview-tools/confirmation.css','order-confirmation.css':'shared/order-confirmation.css','order-timing.js':'shared/order-timing.js','order-confirmation.js':'shared/order-confirmation.js'};
 await page.route('**/test/confirmation/**',async r=>{const name=new URL(r.request().url()).pathname.split('/').pop()||'index.html';if(slow)await new Promise(resolve=>setTimeout(resolve,150));if(paths[name])return r.fulfill({path:paths[name]});return r.abort();});
 await page.goto('/test/confirmation/');
}
test('confirmation draft: pickup timer, early completion, expiry, date and reload use persisted fixture only',async({page})=>{
 await page.clock.install();await setup(page);
 const box=page.locator('#confirmation');await expect(box).toContainText('ЗАКАЗ № 4827');await expect(box).toContainText('ЯЧЕЙКА № 3');await expect(box).toContainText('ОРИЕНТИРОВОЧНО К');await expect(box.locator('.mm-confirmation-minutes')).toHaveText('60');
 await page.clock.runFor(60001);await expect(box.locator('.mm-confirmation-minutes')).toHaveText('59');const time=await box.locator('.mm-confirmation-estimate h2').textContent();await page.reload();await expect(box.locator('.mm-confirmation-estimate h2')).toHaveText(time);await expect(box.locator('.mm-confirmation-minutes')).toHaveText('59');
 await page.locator('#complete').click();await expect(box).toContainText('ВАШ ЗАКАЗ ГОТОВ!');await expect(box.locator('.mm-confirmation-ring')).toHaveCount(0);await expect(box).toContainText('ЯЧЕЙКА № 3');
 await page.locator('#reset').click();await page.locator('#advance').click();await expect(box).toContainText('ВАШ ЗАКАЗ ГОТОВ!');await expect(page.locator('#status-note')).toContainText('accepted');
 await page.locator('#scenario').selectOption('preorder-pickup');await expect(box.locator('.mm-confirmation-estimate')).toContainText('18:30');await expect(box.locator('.mm-confirmation-estimate p')).toHaveCount(1);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('confirmation draft: delivery expiry never claims delivery; no pickup details; waiting and rejection remain honest',async({page,context})=>{
 const external=[],writes=[];page.on('request',r=>{if(new URL(r.url()).hostname!=='127.0.0.1')external.push(r.url());if(r.method()!=='GET')writes.push(r.method());});await setup(page);
 const box=page.locator('#confirmation');await page.locator('#scenario').selectOption('delivery');await expect(box).toContainText('ДОСТАВИМ ОРИЕНТИРОВОЧНО К');await expect(box).toContainText('±15 мин');await expect(box).not.toContainText('ЯЧЕЙКА');await expect(box.locator('address')).toHaveCount(0);
 await page.locator('#advance').click();await expect(box.locator('.mm-confirmation-minutes')).toHaveText('0');await expect(box).not.toContainText('ВАШ ЗАКАЗ ГОТОВ');await expect(page.locator('#status-note')).toContainText('accepted');
 await context.setOffline(true);await page.locator('#scenario').selectOption('pickup');await page.locator('#advance').click();await expect(box).toContainText('ВАШ ЗАКАЗ ГОТОВ!');await context.setOffline(false);
 await page.locator('#scenario').selectOption('waiting');await expect(box).toContainText('ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ');await expect(box.locator('.mm-confirmation-ring')).toHaveCount(0);await expect(box).not.toContainText('ОРИЕНТИРОВОЧНО');
 await page.locator('#scenario').selectOption('rejected');await expect(box).toContainText('ВАШ ЗАКАЗ НЕ ПРИНЯТ');
 await page.locator('#scenario').selectOption('preorder-delivery');await expect(box).toContainText('18:30');await expect(box).not.toContainText('Самовывоз');expect(external).toEqual([]);expect(writes).toEqual([]);
});
test('confirmation draft: delayed local assets, offline elapsed time and return to browser preserve the deadline',async({page,context})=>{
 await page.clock.install();await setup(page,true);
 const box=page.locator('#confirmation'),title=box.locator('.mm-confirmation-estimate h2');await expect(box.locator('.mm-confirmation-minutes')).toHaveText('60');const due=await title.textContent();
 await context.setOffline(true);await page.clock.fastForward(30*60000);await expect(box.locator('.mm-confirmation-minutes')).toHaveText('30');await expect(title).toHaveText(due);
 await page.clock.fastForward(30*60000+1000);await expect(box).toContainText('ВАШ ЗАКАЗ ГОТОВ!');await expect(page.locator('#status-note')).toContainText('accepted');
 await context.setOffline(false);await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await expect(box).toContainText('ВАШ ЗАКАЗ ГОТОВ!');await page.reload();await expect(box).toContainText('ВАШ ЗАКАЗ ГОТОВ!');
});
