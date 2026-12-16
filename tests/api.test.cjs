const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
function load(client,extra={}){
 let options;
 const window={MISSMAKI_CONFIG:{enabled:true,supabaseUrl:'https://fixture-only.supabase.co',publishableKey:'TEST_FIXTURE_ONLY'}};
 const context={window,location:{pathname:'/'},supabase:{createClient(_url,_key,opts){options=opts;return client;}},setTimeout,clearTimeout,setInterval,clearInterval,AbortController,fetch,Response,Date,...extra};
 context.window.supabase=context.supabase;
 vm.createContext(context);vm.runInContext(fs.readFileSync('shared/compat.js','utf8'),context);vm.runInContext(fs.readFileSync('shared/api.js','utf8'),context);return {api:context.window.MM,options:()=>options};
}
test('simultaneous first actions share one anonymous sign-in',async()=>{
 let signins=0,release;const gate=new Promise(resolve=>release=resolve);
 const client={auth:{getSession:async()=>({data:{session:null}}),signInAnonymously:async()=>{signins++;await gate;return {data:{}};}}};
 const {api}=load(client);const a=api.customer(),b=api.customer();await new Promise(resolve=>setImmediate(resolve));assert.equal(signins,1);release();assert.equal(await a,client);assert.equal(await b,client);
});

test('deadline covers a stalled response body, not only headers; a later request can succeed',async()=>{
 let first=true;
 const {api,options}=load({}, {setTimeout(fn,ms){return setTimeout(fn,ms===15000?20:ms);},fetch:async(_url,{signal})=>{
  if(!first)return new Response('{"ok":true}',{headers:{'content-type':'application/json'}});
  first=false;return {status:200,headers:{},arrayBuffer(){return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('body aborted')),{once:true}));}};
 }});
 api.client();await assert.rejects(options().global.fetch('https://fixture.invalid'),/body aborted/);
 assert.deepEqual(await (await options().global.fetch('https://fixture.invalid')).json(),{ok:true});
});

test('a late session response cannot continue a timed out checkout authentication',async()=>{
 let release,signins=0;
 const {api}=load({auth:{getSession:()=>new Promise(resolve=>release=resolve),signInAnonymously:async()=>{signins++;return {};}}},{setTimeout(fn,ms){return setTimeout(fn,ms===15000?20:ms);}});
 await assert.rejects(api.customer(),/Сервер отвечает слишком долго/);release({data:{session:null}});await new Promise(r=>setImmediate(r));assert.equal(signins,0);assert.equal(api._signing,null);
});

test('kiosk uses memory-only sessions and can rotate only its own customer identity',async()=>{
 let clients=0,stopped=0;const options=[];
 const window={MISSMAKI_KIOSK:true,MISSMAKI_CONFIG:{enabled:true,supabaseUrl:'https://fixture.invalid',publishableKey:'FIXTURE_ONLY'}};
 const {api}=load({}, {window,supabase:{createClient(_u,_k,opts){clients++;options.push(opts);return {auth:{stopAutoRefresh(){stopped++;}}};}}});
 const old=api.client();assert.equal(options[0].auth.persistSession,false);api.resetKioskCustomer();assert.notEqual(api.client(),old);assert.equal(clients,2);assert.equal(stopped,1);
 const normal=load({}).api;assert.throws(()=>normal.resetKioskCustomer(),/только киоску/);
});

test('technical diagnostics accept only fixed codes and never arbitrary error text',()=>{
 const map=new Map(),storage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};
 const {api}=load({}, {localStorage:storage});assert(api);
 // The logger is exposed on the window, not the database API.
 const window={MISSMAKI_CONFIG:{enabled:false}};load({}, {window,localStorage:storage});
 window.MMTechnical.record('SECRET /customer?phone=0000000000');assert.equal(map.size,0);
 window.MMTechnical.record('network_failed');window.MMTechnical.record('network_failed');
 const rows=JSON.parse(map.get('mm-technical-v1'));assert.equal(rows.length,1);assert.deepEqual(Object.keys(rows[0]).sort(),['at','code','revision']);
 const kiosk={MISSMAKI_KIOSK:true,parent:{localStorage:storage},MISSMAKI_CONFIG:{enabled:false}};
 load({}, {window:kiosk,localStorage:{getItem(){throw Error('Ephemeral customer store is separate');}}});
 kiosk.MMTechnical.record('menu_failed');assert.equal(JSON.parse(map.get('mm-technical-v1')).at(-1).code,'menu_failed');
});
test('hung API requests time out and external cancellation is forwarded',async()=>{
 const timers=new Map();let seq=0;
 const {api,options}=load({}, {setTimeout(fn){timers.set(++seq,fn);return seq;},clearTimeout(id){timers.delete(id);},fetch(_url,init){return new Promise((_resolve,reject)=>{if(init.signal.aborted)return reject(Error('aborted'));init.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});});}});
 api.client();const f=options().global.fetch;
 const first=f('https://fixture-only.supabase.co');assert.equal(timers.size,1);[...timers.values()][0]();await assert.rejects(first,/aborted/);assert.equal(timers.size,0);
 const c=new AbortController();const second=f('https://fixture-only.supabase.co',{signal:c.signal});c.abort();await assert.rejects(second,/aborted/);assert.equal(timers.size,0);
});

test('disabled anonymous provider gives an explicit error without a false order confirmation',async()=>{
 for(const code of ['anonymous_provider_disabled',422]){const client={auth:{getSession:async()=>({data:{session:null}}),signInAnonymously:async()=>({error:{code,message:'Anonymous sign-ins are disabled'}})}};
 const {api}=load(client);await assert.rejects(api.customer(),/отключён анонимный вход покупателей.*Заказ не отправлен/);}
});

test('admin guest diagnostics use isolated anonymous SDK clients and never staff credentials',async()=>{
 const staff={auth:{getSession:async()=>({data:{session:{user:{id:'STAFF_FIXTURE'}}}})}};const calls=[];
 const guest={rpc:async(name,args)=>{calls.push(name);if(name==='guest_challenge')return {data:{seal:'test',bits:18},error:null};if(name==='guest_session')return {data:{ok:true,expiresAt:new Date(Date.now()+86400000).toISOString()},error:null};return {data:[],error:null};}};
 const {api}=load(staff,{crypto:globalThis.crypto,navigator:{locks:null},supabase:{createClient(_u,_k,opts){return opts.auth.storageKey.startsWith('mm-guest-probe-')?guest:staff;}}});
 api.solve=async()=> 'fixture-proof';const a=await api.sandboxGuest(),b=await api.sandboxGuest();assert.notEqual(a.guestRecord().token,b.guestRecord().token);assert.equal(api.client(),staff);assert.equal(a.client(),guest);assert.equal(api.guestRecord(),null);assert.equal(await api.hasCustomer(),true);assert.deepEqual(calls,['guest_challenge','guest_session','guest_challenge','guest_session']);
});

test('anonymous Auth uses server proof and a required missing guard fails closed',async()=>{
 let signed;
 const client={rpc:async()=>({data:{bits:18,seal:'a'.repeat(64),nonce:'fixture',expires:1}}),auth:{signInAnonymously:async options=>{signed=options;return {data:{}};}}};const {api}=load(client);api.solve=async challenge=>{assert.equal(challenge.bits,18);return '123';};await api.signInAnonymous(client);assert.equal(signed.options.data.mm_proof.solution,'123');assert.equal(signed.options.data.mm_proof.challenge.nonce,'fixture');
 const window={MISSMAKI_CONFIG:{enabled:true,supabaseUrl:'https://orders.example.com',publishableKey:'TEST_FIXTURE_ONLY',authProofRequired:true}};let calls=0;const missing={rpc:async()=>({data:null,error:{code:'PGRST202'}}),auth:{signInAnonymously:async()=>{calls++;}}};load(missing,{window});await assert.rejects(window.MM.signInAnonymous(missing),/защита ещё не установлена/);assert.equal(calls,0);
});
test('pickup messages use only server cell/date/time; delivery and legacy orders keep their existing message',()=>{
 const {api}=load({});
 const row={number:42,status:'accepted',minutes:15,fulfillment:'pickup',timing:'asap',pickup_number:1};
 assert.equal(api.orderMessage(row),'ВАШ ЗАКАЗ ПРИНЯТ!\nБудет готов через 15 минут.\nБудем Вас ждать!\n\nЯчейка самовывоза: №1\nОплата при получении на кассе.');
 const preorder=api.orderMessage({...row,timing:'preorder',pickup_number:2,requested_date:'2026-11-05',requested_time:'18:30:00'});assert(preorder.includes('05.11.2026'));assert(preorder.includes('18:30'));assert(preorder.includes('Ячейка самовывоза: №2'));assert(!preorder.includes('Время ожидания'));
 assert.equal(api.orderMessage({...row,fulfillment:'delivery',pickup_number:null}),'ВАШ ЗАКАЗ ПРИНЯТ!\nДоставим в течение 15 минут.');assert.equal(api.orderMessage({...row,pickup_number:null}),'ВАШ ЗАКАЗ ПРИНЯТ!\nБудет готов через 15 минут.\nБудем Вас ждать!');
 assert.equal(api.orderMessage({...row,status:'rejected'}),'ВАШ ЗАКАЗ НЕ ПРИНЯТ.\nК сожалению, сейчас мы не можем выполнить Ваш заказ. Приносим свои извинения.');
});
test('customer status reads pickup fields after migration and safely falls back before migration',async()=>{
 const columns=[];let attempt=0;const client={auth:{getSession:async()=>({data:{session:{user:{id:'fixture'}}}})},from(){const q={select(s){columns.push(s);return q;},eq(){return q;},async maybeSingle(){return ++attempt===1?{error:{code:'42703'}}:{data:{number:42,status:'accepted',minutes:15}};}};return q;}};
 const {api}=load(client);assert.equal((await api.order('fixture')).number,42);assert(columns[0].includes('pickup_number'));assert.equal(columns[1],'number,status,minutes');
});

test('scheduled messages use requested fulfillment/time and Moscow date without changing ordinary orders',()=>{
 const {api}=load({});const now=new Date('2026-11-24T22:00:00Z');
 const row={number:42,status:'accepted',minutes:15,timing:'preorder',fulfillment:'delivery',requested_date:'2026-11-25',requested_time:'18:30:00'};
 assert.equal(api.orderMessage(row,now),'ВАШ ПРЕДЗАКАЗ ПРИНЯТ!\nДоставим к 18:30 25.11.2026.');
 assert.equal(api.orderMessage({...row,requested_date:'2026-11-26'},now),'ВАШ ПРЕДЗАКАЗ ПРИНЯТ!\nДоставим к 18:30 26.11.2026.');
 assert.equal(api.orderMessage({...row,fulfillment:'pickup'},now),'ВАШ ПРЕДЗАКАЗ ПРИНЯТ!\nБудет готов к 18:30 25.11.2026.\nБудем Вас ждать!');
 assert(api.orderMessage({...row,fulfillment:'pickup',pickup_number:6},now).includes('Ячейка самовывоза: №6'));
 assert.equal(api.orderMessage({...row,status:'rejected'},now),'ВАШ ЗАКАЗ НЕ ПРИНЯТ.\nК сожалению, сейчас мы не можем выполнить Ваш заказ. Приносим свои извинения.');
 assert.equal(api.orderMessage({...row,timing:'asap'},now),'ВАШ ЗАКАЗ ПРИНЯТ!\nДоставим в течение 15 минут.');
});
