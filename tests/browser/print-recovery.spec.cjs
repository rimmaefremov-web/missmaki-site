const {test,expect}=require('@playwright/test');
const {randomUUID}=require('node:crypto');
async function fixture(page,context,{printerOff=false,apiOff=false,loseAck=false,safeDefer=false}={}){
 const jobs=['preorder','gift'].map(kind=>({id:randomUUID(),claim:randomUUID(),status:'queued',payload:kind==='gift'?{kind,number:701,message:'Локальный тест',raster:'',width:0,height:0}:{kind,order:{number:701,requested_date:'2030-01-01',requested_time:'18:30',fulfillment:'pickup',items:[{name:'Тестовая позиция',quantity:1,price:100}],delivery:0,total:100}}}));
 jobs.unshift({id:randomUUID(),status:'sent'});const sends=[],state={printerOff,apiOff,loseAck,claims:0};
 await context.route('**/queue-fixture.html',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><div class="tools"></div>'}));
 await context.route(/https:\/\//,r=>r.abort());
 await context.exposeBinding('__queueRpc',async(_,name,args)=>{
  if(state.apiOff)throw Error('Нет интернета');
  if(name==='gift_capabilities')return {version:11,printingEnabled:true};
  if(name==='print_features')return {safeDefer,manualOrder:safeDefer};
  if(name==='print_overview')return {gifts:[],jobs:jobs.map(j=>({id:j.id,status:j.status}))};
  if(name==='print_claim'){state.claims++;if(jobs.some(j=>j.status==='claimed'))return null;const j=jobs.find(j=>j.status==='queued');if(!j)return null;j.status='claimed';return {id:j.id,claim:j.claim,payload:j.payload};}
  if(name==='print_order'){jobs.push({id:args.p_request,claim:randomUUID(),status:'queued',payload:{kind:'receipt',order:{number:701,created_at:'2026-12-04T10:00:00Z',timing:'asap',fulfillment:'pickup',items:[{name:'Тест',quantity:1,price:100}],delivery:0,total:100}}});return args.p_request;}
  if(name==='print_defer'){const j=jobs.find(j=>j.id===args.p_job);j.status='queued';return;}
  if(name==='print_result'){if(state.loseAck)throw Error('Ответ потерян');const j=jobs.find(j=>j.id===args.p_job);if(j&&j.claim===args.p_claim&&(j.status==='claimed'||safeDefer&&j.status==='unknown'))j.status=args.p_status;return;}
  throw Error('Unexpected test RPC '+name);
 });
 await context.exposeBinding('__recordSend',async(_,id)=>{sends.push(id);return !state.printerOff;});
 async function start(){await page.goto('/queue-fixture.html');await page.addScriptTag({url:'/shared/compat.js'});await page.addScriptTag({url:'/shared/thermal.js'});await page.evaluate(safeDefer=>{window.__safeDefer=safeDefer;window.MM={rpc:(name,args)=>__queueRpc(name,args)};window.MissMakiPrinter={deviceId:()=> '11111111-1111-4111-8111-111111111111',send(id,claim){__recordSend(id).then(ok=>MMPrinting.nativeResult(id,claim,ok,__safeDefer));}};},safeDefer);await page.addScriptTag({url:'/kitchen/printing.js'});}
 async function tick(){await page.evaluate(()=>MMPrinting.refresh([{id:'fixture-order'}]));}
 return {jobs,sends,state,start,tick};
}
test('offline tablet: server queue drains on launch and reload never repeats sent preorder/gift',async({page,context})=>{
 const f=await fixture(page,context);expect(f.sends).toHaveLength(0);expect(f.jobs.map(j=>j.status)).toEqual(['sent','queued','queued']);
 await f.start();await f.tick();await expect.poll(()=>f.jobs[1].status).toBe('sent');await f.tick();await expect.poll(()=>f.jobs[2].status).toBe('sent');
 await f.start();await f.tick();expect(f.sends).toEqual(f.jobs.slice(1).map(j=>j.id));
});
test('internet absent before claim: queued jobs survive and resume automatically after reconnect',async({page,context})=>{
 const f=await fixture(page,context,{apiOff:true});await f.start();await f.tick();expect(f.sends).toHaveLength(0);expect(f.jobs[1].status).toBe('queued');f.state.apiOff=false;
 // A new launch immediately retries capability discovery, without any employee print action.
 await f.start();await f.tick();await expect.poll(()=>f.jobs[1].status).toBe('sent');await f.tick();await expect.poll(()=>f.jobs[2].status).toBe('sent');
});
test('current limitation: printer disconnected produces unknown, never automatic repeat after reconnect',async({page,context})=>{
 const f=await fixture(page,context,{printerOff:true});await f.start();await f.tick();await expect.poll(()=>f.jobs[1].status).toBe('unknown');f.state.printerOff=false;
 await f.start();await f.tick();await expect.poll(()=>f.jobs[2].status).toBe('sent');expect(f.sends.filter(id=>id===f.jobs[1].id)).toHaveLength(1);expect(f.jobs[1].status).toBe('unknown');
});
test('power/internet lost around acknowledgement: expired claim is not blindly printed twice',async({page,context})=>{
 const f=await fixture(page,context,{loseAck:true});await f.start();await f.tick();await expect.poll(()=>f.sends.length).toBe(1);expect(f.jobs[1].status).toBe('claimed');
 // Model server cleanup after its two-minute claim timeout; SQL checks cover the real function.
 f.jobs[1].status='unknown';f.state.loseAck=false;await f.start();await f.tick();await expect.poll(()=>f.jobs[2].status).toBe('sent');expect(f.sends.filter(id=>id===f.jobs[1].id)).toHaveLength(1);
});

test('012: native proof of zero bytes returns job to queue and reconnect sends it once',async({page,context})=>{
 const f=await fixture(page,context,{printerOff:true,safeDefer:true});await f.start();await f.tick();await expect.poll(()=>f.jobs[1].status).toBe('queued');f.state.printerOff=false;
 await f.tick();await expect.poll(()=>f.jobs[1].status).toBe('sent');await f.tick();await expect.poll(()=>f.jobs[2].status).toBe('sent');
 await f.start();await f.tick();expect(f.sends.filter(id=>id===f.jobs[1].id)).toHaveLength(2); // one failed zero-byte attempt, one transfer
});

test('manual receipt button prints ordinary accepted order without repeating its gift',async({page,context})=>{
 const f=await fixture(page,context,{safeDefer:true});await f.start();await f.tick();await expect.poll(()=>f.jobs[1].status).toBe('sent');await f.tick();await expect.poll(()=>f.jobs[2].status).toBe('sent');
 await page.evaluate(()=>{const card=document.createElement('article');MMPrinting.decorate({id:'fixture-order',number:701,status:'accepted',timing:'asap'},card);document.body.append(card);});await page.getByRole('button',{name:'🖨 Распечатать заказ'}).click();await f.tick();await expect.poll(()=>f.jobs.at(-1).status).toBe('sent');expect(f.jobs.at(-1).payload.kind).toBe('receipt');expect(f.sends.filter(id=>id===f.jobs[2].id)).toHaveLength(1);
});

test('012: lost server acknowledgement is saved across reload without retransmitting bytes',async({page,context})=>{
 const f=await fixture(page,context,{safeDefer:true,loseAck:true});await f.start();await f.tick();await expect.poll(()=>f.sends.length).toBe(1);await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('mm-print-acks')||'[]').length)).toBe(1);
 f.jobs[1].status='unknown';f.state.loseAck=false;await f.start();await f.tick();await expect.poll(()=>f.jobs[1].status).toBe('sent');await expect.poll(()=>f.jobs[2].status).toBe('sent');expect(f.sends).toHaveLength(2);
});
