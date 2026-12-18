const {test,expect}=require('@playwright/test');
const {randomUUID}=require('node:crypto'),fs=require('node:fs');
async function setup(page,context,{fulfillment='delivery',timing='asap',native=false,printerOff=false,loseResponse=false}={}){
 const order={id:'11111111-1111-4111-8111-111111111111',number:701,status:'accepted',fulfillment,timing,area:'Южный',address:'Северная, 10',phone:'+7 900 000-00-00',total:4850,comment:'Позвонить по приезде.',items:[{name:'Филадельфия',quantity:2},{name:'Подарочный ролл: проверить оригинал документа',quantity:1}]};
 const state={requests:[],jobs:[],sends:[],printerOff,loseResponse};
 await context.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await context.route('**/courier-fixture.html',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/kitchen/kitchen.css"><div class="tools"></div><article id="test-card"></article>'}));
 await context.exposeBinding('__courierRpc',async(_,name,args)=>{
  if(name==='print_features')return {courier:true,manualOrder:true,safeDefer:true};
  if(name==='gift_capabilities')return {version:11,printingEnabled:native};
  if(name==='print_overview')return {gifts:[],jobs:state.jobs.map(j=>({order_id:order.id,kind:'courier',id:j.id,status:j.status}))};
  if(name==='print_courier'){
   state.requests.push(args);let j=state.jobs.find(j=>j.id===args.p_request)||state.jobs.find(j=>['queued','claimed'].includes(j.status));
   if(!j){j={id:args.p_request,claim:randomUUID(),status:'queued',payload:{kind:'courier',order}};state.jobs.push(j);}
   if(state.loseResponse){state.loseResponse=false;throw Error('Ответ потерян после сохранения');}return j.id;
  }
  if(name==='print_outstanding')return [];
  if(name==='print_claim_v2'){const j=state.jobs.find(j=>j.status==='queued');if(!j)return null;j.status='claimed';return j;}
  if(name==='print_defer'){state.jobs.find(j=>j.id===args.p_job).status='queued';return;}
  if(name==='print_result'){state.jobs.find(j=>j.id===args.p_job).status=args.p_status;return;}
  throw Error('Unexpected isolated RPC '+name);
 });
 await context.exposeBinding('__courierSend',async(_,id)=>{state.sends.push(id);return !state.printerOff;});
 async function start(){
  await page.goto('/courier-fixture.html');await page.addScriptTag({url:'/shared/compat.js'});await page.addScriptTag({url:'/shared/thermal.js'});
  await page.evaluate(({order,native})=>{window.__courierOrder=order;window.MM={rpc:(n,a)=>__courierRpc(n,a)};if(native)window.MissMakiPrinter={deviceId:()=> '22222222-2222-4222-8222-222222222222',hasAttempt:()=>true,send(id,claim){__courierSend(id).then(ok=>MMPrinting.nativeResult(id,claim,ok,!ok));}};},{order,native});
  await page.addScriptTag({url:'/kitchen/printing.js'});await page.evaluate(async()=>{await MMPrinting.refresh([__courierOrder]);MMPrinting.decorate(__courierOrder,document.querySelector('#test-card'));});
 }
 return {order,state,start};
}
for(const fulfillment of ['delivery','pickup'])for(const timing of ['asap','preorder'])test(`courier: ${fulfillment}/${timing} button is adjacent, square and delivery-only`,async({page,context})=>{
 const f=await setup(page,context,{fulfillment,timing});await f.start();const b=page.getByRole('button',{name:'Курьеру',exact:true});
 await expect(page.getByRole('button',{name:'🖨 Распечатать заказ'})).toBeVisible();
 if(fulfillment==='pickup')await expect(b).toHaveCount(0);else{await expect(b).toBeVisible();await expect(b).toHaveCSS('background-color','rgb(0, 0, 0)');await expect(b).toHaveCSS('color','rgb(255, 255, 255)');expect(await b.evaluate(n=>[n.offsetWidth,n.offsetHeight,n.previousElementSibling.textContent])).toEqual([72,72,'🖨 Распечатать заказ']);expect(await b.evaluate(n=>Math.abs(n.getBoundingClientRect().y-n.previousElementSibling.getBoundingClientRect().y)<2)).toBe(true);}
 expect(f.state.requests).toHaveLength(0);expect(f.state.sends).toHaveLength(0);
});
test('courier: double tap, rerender, lost response/reload and intentional repeat retain safe request IDs',async({page,context})=>{
 await page.clock.install();const f=await setup(page,context,{loseResponse:true});await f.start();const b=()=>page.getByRole('button',{name:'Курьеру',exact:true});
 page.on('dialog',()=>{throw Error('Courier printing must not open confirmation dialogs');});
 await b().click();await expect(page.locator('.print-info [role=status]')).toContainText('Ответ потерян');const first=f.state.requests[0].p_request;
 await page.evaluate(()=>{const card=document.querySelector('#test-card');card.replaceChildren();MMPrinting.decorate(__courierOrder,card);});await expect(b()).toBeDisabled();
 await f.start();await page.clock.runFor(1001);await b().click();expect(f.state.requests[1].p_request).toBe(first);expect(f.state.jobs).toHaveLength(1);
 await b().evaluate(n=>{for(let i=0;i<20;i++)n.click();});expect(f.state.requests).toHaveLength(2);await page.clock.runFor(5001);
 f.state.jobs[0].status='sent';await b().click();expect(f.state.requests[2].p_request).not.toBe(first);expect(f.state.jobs).toHaveLength(2);expect(f.state.sends).toHaveLength(0);expect(f.order.status).toBe('accepted');
});
test('courier: queued manual job survives printer failure and reconnect without automatic duplicates',async({page,context})=>{
 const f=await setup(page,context,{native:true,printerOff:true});await f.start();expect(f.state.jobs).toHaveLength(0);await page.getByRole('button',{name:'Курьеру',exact:true}).click();await expect.poll(()=>f.state.sends.length).toBe(1);await expect.poll(()=>f.state.jobs[0]?.status).toBe('queued');const id=f.state.jobs[0].id;
 f.state.printerOff=false;await page.evaluate(()=>MMPrinting.refresh([__courierOrder]));await expect.poll(()=>f.state.jobs[0].status).toBe('sent');await f.start();await page.evaluate(()=>MMPrinting.refresh([__courierOrder]));expect(f.state.sends.filter(x=>x===id)).toHaveLength(2); // one zero-byte failure and one transfer
 expect(f.state.jobs).toHaveLength(1);expect(f.order.status).toBe('accepted');
});
for(const birthdayGift of [false,true])test(`courier: compact raster, left alignment and document frame ${birthdayGift}`,async({page,context})=>{
 const f=await setup(page,context);await f.start();
 const result=await page.evaluate(birthdayGift=>{
  const o={...__courierOrder,birthdayGift,items:[],pickup_number:4,payment:'При получении: СБП',comment:'Позвонить.\nДополнения подтверждены. Не добавлены: Васаби.'},calls=[],frames=[];
  const text=CanvasRenderingContext2D.prototype.fillText,frame=CanvasRenderingContext2D.prototype.strokeRect;
  CanvasRenderingContext2D.prototype.fillText=function(t,x,y,...a){calls.push({text:t,x,align:this.textAlign,font:this.font});return text.call(this,t,x,y,...a);};CanvasRenderingContext2D.prototype.strokeRect=function(...a){frames.push(a);return frame.apply(this,a);};
  let c;try{c=MMPrinting.receipt({kind:'courier',order:o});}finally{CanvasRenderingContext2D.prototype.fillText=text;CanvasRenderingContext2D.prototype.strokeRect=frame;}
  return {calls,frames,width:c.width,height:c.height,prefix:Array.from(MMPrinting.bytes(c).slice(0,5)),image:c.toDataURL()};
 },birthdayGift);
 expect(result.prefix).toEqual([27,64,27,97,0]);expect(result.width).toBe(576);expect(result.height).toBeLessThan(800);expect(result.frames).toHaveLength(birthdayGift?1:0);expect(result.calls.every(c=>c.align==='left'&&c.font.includes('bold'))).toBe(true);
 const text=result.calls.map(c=>c.text).join(' ');expect(text).toContain('ИТОГО: 4850 ₽');for(const unwanted of ['ЯЧЕЙКА','Филадельфия','СБП','Не добавлены'])expect(text).not.toContain(unwanted);expect(text.includes('ОРИГИНАЛ ДОКУМЕНТА!')).toBe(birthdayGift);
 fs.writeFileSync(test.info().outputPath('courier.png'),Buffer.from(result.image.split(',')[1],'base64'));
});
