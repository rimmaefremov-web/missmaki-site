const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('shared/freshness.js','utf8');
function fixture(initial={}){
 const loaded=Date.parse('2026-12-16T10:00:00Z');
 const state={now:loaded+60000,fields:[],cart:{},requests:[],reloads:0,...initial};
 const timers=new Map(),storage=new Map();let seq=0;
 const document={lastModified:new Date(loaded).toString(),get hidden(){return !!state.hidden;},get readyState(){return state.ready||'complete';},documentElement:{dataset:{}},get activeElement(){return {matches:()=>!!state.focused};},
  getElementById(id){if(id==='status')return {classList:{contains:()=>!!state.confirmation}};if(id==='review-send')return {disabled:!!state.reviewBusy};return null;},
  querySelector(){return state.modal||state.preparing||state.photo?{}:null;},querySelectorAll(){return state.fields;},addEventListener(){}};
 Object.defineProperty(document.documentElement.dataset,'mmOrderWaiting',{get:()=>state.waiting?'true':'false'});
 const location={href:'https://missmaki.example/',reload(){state.reloads++;}};
 const window={location,addEventListener(){},MISSMAKI_KIOSK:!!state.kiosk};window.parent=state.frame?{}:window;
 class Clock extends Date{static now(){return state.now;}}
 const response=()=>({ok:true,headers:new Headers({'Last-Modified':new Date(loaded+(state.modifiedOffset??120000)).toUTCString()})});
 const context={window,document,location,URL,AbortController,Date:Clock,cart:state.cart,busy:!!state.busy,
  localStorage:{getItem(){if(state.blockedStorage)throw Error('Storage unavailable');return state.pending?'saved-request':null;}},sessionStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},
  setTimeout(fn,delay){timers.set(++seq,{fn,delay});return seq;},clearTimeout(id){timers.delete(id);},setInterval(fn,delay){timers.set(++seq,{fn,delay});return seq;},
  fetch:async(url,options)=>{state.requests.push({url:String(url),...options});if(state.error)throw Error('Offline');return state.fetch?state.fetch():response();}};
 vm.runInNewContext(source,context);
 return {state,context,response,async fire(){state.now+=35000;const t=[...timers.values()].find(x=>x.delay===35000);await t?.fn();}};
}
test('idle client revalidates only HEAD and reloads a newer release without clearing storage',async()=>{
 const f=fixture();await f.fire();assert.equal(f.state.reloads,1);assert.equal(f.state.requests.length,1);
 const r=f.state.requests[0];assert.equal(r.method,'HEAD');assert.equal(r.cache,'no-cache');assert.equal(r.mode,'same-origin');assert.equal(r.url,'https://missmaki.example/index.html');
 await f.fire();assert.equal(f.state.reloads,1);
});
test('unchanged and older documents never reload',async()=>{for(const modifiedOffset of [0,-60000]){const f=fixture({modifiedOffset});await f.fire();assert.equal(f.state.reloads,0);}});
test('cart, pending response, confirmation, gift and editing prevent automatic reload',async()=>{
 const cases=[{cart:{sku:{quantity:1}}},{pending:true},{waiting:true},{confirmation:true},{busy:true},{preparing:true},{photo:true},{modal:true},{focused:true},{reviewBusy:true},{hidden:true},{ready:'loading'},{blockedStorage:true},
  {fields:[{type:'text',tagName:'INPUT',value:'Тестовый черновик',defaultValue:''}]},{fields:[{type:'radio',tagName:'INPUT',checked:true,defaultChecked:false}]},
  {fields:[{type:'select-one',tagName:'SELECT',value:'b',options:[{value:'a'}],querySelector:()=>null}]},{fields:[{type:'file',tagName:'INPUT',value:'local-photo.png',defaultValue:''}]}];
 for(const state of cases){const f=fixture(state);await f.fire();assert.equal(f.state.reloads,0,JSON.stringify(state));assert.equal(f.state.requests.length,0,JSON.stringify(state));}
});
test('new user activity while HEAD is pending cancels the reload',async()=>{
 let release;const f=fixture({fetch:()=>new Promise(resolve=>release=resolve)});const checking=f.fire();f.state.cart.sku={quantity:1};release(f.response());await checking;assert.equal(f.state.reloads,0);
});
test('a failed check leaves ordering alone and the next check can recover',async()=>{
 const f=fixture({error:true});await f.fire();assert.equal(f.state.reloads,0);f.state.error=false;await f.fire();assert.equal(f.state.reloads,1);
});
test('kiosk and embedded documents keep their own safe idle refresh lifecycle',async()=>{for(const state of [{kiosk:true},{frame:true}]){const f=fixture(state);await f.fire();assert.equal(f.state.requests.length,0);assert.equal(f.state.reloads,0);}});
