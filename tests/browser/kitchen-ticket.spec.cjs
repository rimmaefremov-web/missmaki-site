const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const item=(sku,name,quantity=1)=>({sku,name,quantity,price:50});
for(const fulfillment of ['delivery','pickup'])for(const timing of ['asap','preorder'])test(`kitchen ticket: ${fulfillment}/${timing} shares the paper layout, quantities and safe comments`,async({page,context})=>{
 const order={id:'local-ticket',number:4827,pickup_number:3,fulfillment,timing,status:'new',version:1,total:4850,delivery:200,created_at:'2026-12-16T10:00:00Z',requested_date:'2030-01-02',requested_time:'18:30:00',name:'Тестовый клиент',phone:'+7 900 000-00-00',area:'п. Южный',address:'ул. Северная, 10',payment:'При получении: карта / СБП / наличные',comment:'Позвонить по приезде.\nНе добавлять кунжут.\nДополнения подтверждены. Не добавлены: Васаби.\n🎂 ПОДАРОЧНЫЙ РОЛЛ 0 ₽ (стоимость 500 ₽). При получении проверить ОРИГИНАЛ документа: день рождения именно сегодня. Без документа получить 500 ₽ за ролл.',items:[item('33:0','Соус — Спайси'),item('31:0','Суши — Лосось'),item('33:2','Соус — Цезарь'),item('6:0','Цезарь — Курица',2),item('33:3','Соус — Унаги'),item('34:x','Палочки',3),item('35:x','Имбирь',2),item('36:x','Васаби',2),item('32:0','Запечённые мидии киви'),item('30:0','Спайси гункан — Лосось'),item('20:x','Сет Филадельфия'),item('33:1','Соус — Соевый',3),item('16:0','Суши-пицца'),item('','Подарочный ролл: проверить оригинал документа; без подтверждения 500 ₽')]};
 await context.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await context.route('**/shared/config.js',r=>r.fulfill({contentType:'application/javascript',body:"window.MISSMAKI_CONFIG={enabled:true,supabaseUrl:'https://fixture.invalid',publishableKey:'FIXTURE_ONLY'}"}));
 await context.route('**/shared/vendor/supabase.js',r=>r.fulfill({contentType:'application/javascript',body:`window.__ticketOrder=${JSON.stringify(order)};window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:{user:{id:'staff-fixture'}}}})},rpc:async n=>({data:n==='is_staff'?true:null}),from(table){const q={select(){return q},eq(){return q},order(){return q},range:async()=>({data:table==='orders'?[__ticketOrder]:[]})};return q;},channel(){const c={on(){return c},subscribe(){return c}};return c;},removeChannel(){}})};`}));
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/kitchen/');const sheet=page.locator('.kitchen-ticket');await expect(sheet).toBeVisible();
 const expected=await page.evaluate(()=>MMKitchenOrder.blocks(__ticketOrder));expect(await sheet.locator(':scope > *').evaluateAll(nodes=>nodes.map(n=>n.tagName==='HR'?'':n.textContent))).toEqual(expected.map(b=>b.text));
 await expect(sheet).not.toContainText('Дополнения подтверждены');await expect(sheet).not.toContainText('Не добавлены');await expect(sheet).not.toContainText('документа');await expect(sheet).not.toContainText('СБП');await expect(sheet).toContainText('● Палочки — 3 пары');
 await expect(sheet.locator('.ticket-comment')).toHaveText('КОММЕНТАРИЙ:\nПозвонить по приезде.\nНе добавлять кунжут.');
 expect(await sheet.locator(':scope > *').evaluateAll(ns=>ns.every(n=>getComputedStyle(n).textAlign==='left'))).toBe(true);
 expect(await sheet.locator('.ticket-order').evaluate(n=>parseFloat(getComputedStyle(n).fontSize))).toBeGreaterThanOrEqual(28);
 const result=await page.evaluate(()=>{
  const calls=[],fill=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(t,x,y,...rest){calls.push({text:t,x,align:this.textAlign});return fill.call(this,t,x,y,...rest);};
  let c;try{c=MMPrinting.receipt({kind:__ticketOrder.timing==='preorder'?'preorder':'receipt',order:__ticketOrder});}finally{CanvasRenderingContext2D.prototype.fillText=fill;}
  const bytes=MMPrinting.bytes(c);return {calls,width:c.width,height:c.height,prefix:Array.from(bytes.slice(0,5)),image:c.toDataURL(),sourceComment:__ticketOrder.comment};
 });
 expect(result.prefix).toEqual([27,64,27,97,0]);expect(result.width).toBe(576);expect(result.height).toBeGreaterThan(500);expect(result.calls.every(c=>c.x===18&&c.align==='left')).toBe(true);
 const normalize=s=>s.replace(/\s+/g,' ').trim();expect(normalize(result.calls.map(c=>c.text).join(' '))).toBe(normalize(expected.filter(b=>b.role!=='rule').map(b=>b.text).join(' ')));
 expect(result.sourceComment).toContain('Дополнения подтверждены');expect(errors).toEqual([]);
 await sheet.screenshot({path:test.info().outputPath('staff-card.png')});fs.writeFileSync(test.info().outputPath('80mm-ticket.png'),Buffer.from(result.image.split(',')[1],'base64'));
});
