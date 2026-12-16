/* MM_COMPAT_BUNDLE_START */
/* Secure browser compatibility. No Math.random fallback; no identifiers change on retry. */
(function(root){
 'use strict';
 // Upgrade only the production hosts; keep local and preview HTTP environments intact.
 if(root.location&&root.location.protocol==='http:'&&/^(www\.)?missmaki\.ru$/i.test(root.location.hostname)){
  let target=root;
  // Upgrade the same-origin kiosk wrapper as well, including an older cached wrapper.
  try{if(root.top&&root.top!==root&&root.top.location.origin===root.location.origin)target=root.top;}catch(e){}
  const loc=target.location;loc.replace('https://'+loc.host+loc.pathname+loc.search+loc.hash);
 }
 function uuid(){
  const c=root.crypto;
  if(c&&typeof c.randomUUID==='function'&&c.randomUUID!==uuid){try{return c.randomUUID();}catch(e){/* CSPRNG fallback below. */}}
  if(!c||typeof c.getRandomValues!=='function')throw Error('Для безопасного оформления откройте сайт в обновлённом Safari или Chrome по HTTPS.');
  const b=new Uint8Array(16);c.getRandomValues(b);b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
  const h=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
  return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
 }
 function message(error,fallback){
  const text=typeof error==='string'?error:error&&error.message;
  if(typeof text==='string'&&/[А-Яа-яЁё]/.test(text)&&!/(randomUUID|crypto\.|TypeError|ReferenceError|SyntaxError|undefined|not a function|PGRST|SQLSTATE|JWT|\bat\s+https?:\/\/)/i.test(text))return text.slice(0,500);
  return fallback||'Не удалось подтвердить отправку. Проверьте интернет и повторите с той же корзиной — повторный заказ не создастся.';
 }
 function ensureCheckoutCrypto(){
  if(root.isSecureContext===false||!root.crypto||!root.crypto.subtle||typeof root.crypto.subtle.digest!=='function')throw Error('Для безопасного оформления откройте https://missmaki.ru в Safari или Chrome. Во встроенном браузере выберите «Открыть в браузере».');
 }
 // Also support older cached inline scripts that still call the missing native API.
 if(root.crypto&&typeof root.crypto.randomUUID!=='function'){try{Object.defineProperty(root.crypto,'randomUUID',{value:uuid,writable:true,configurable:true});}catch(e){/* Direct MMCompat.uuid remains available on sealed Crypto objects. */}}
 root.MMCompat=Object.freeze({uuid,message,ensureCheckoutCrypto});
})(typeof globalThis!=='undefined'?globalThis:window);
/* MM_COMPAT_BUNDLE_END */
/* global supabase */
(()=>{
 // Detect an older cached kiosk wrapper even before its checkout bootstrap is updated.
 try{if(!window.MISSMAKI_KIOSK&&window.parent!==window&&/\/kiosk\.html$/.test(window.parent.location.pathname))Object.defineProperty(window,'MISSMAKI_KIOSK',{value:true});}catch(e){}
 const c=window.MISSMAKI_CONFIG;
 let client;
 // Local, bounded diagnostic codes only. Never store messages, URLs, payloads or identities.
 const technicalCodes=new Set(['network_timeout','network_failed','session_timeout','checkout_failed','menu_failed','javascript_failed','photo_timeout']);
 window.MMTechnical={record(code){if(!technicalCodes.has(code))return;try{const storage=window.MISSMAKI_KIOSK&&window.parent&&window.parent!==window?window.parent.localStorage:localStorage;const key='mm-technical-v1';let rows=JSON.parse(storage.getItem(key)||'[]');if(!Array.isArray(rows))rows=[];rows=rows.filter(r=>technicalCodes.has(r.code)&&Number.isFinite(r.at)&&Date.now()-r.at<7*86400000).slice(-49).map(({code,at})=>({code,at,revision:'stability1'}));const previous=rows[rows.length-1];if(previous?.code===code&&Date.now()-previous.at<30000)return;rows.push({code,at:Date.now(),revision:'stability1'});storage.setItem(key,JSON.stringify(rows));}catch(e){}}};
 const failedImages=new Set();
 window.addEventListener?.('error',event=>{
  if(event.target?.tagName==='IMG'){
   // Only retry our immutable menu photographs; never touch customer photos.
   const src=event.target.getAttribute('src');
   if(/^(?:\.\/)?assets\/menu\/[a-f0-9]{20}\.(webp|png|jpg)$/.test(src||'')){for(const old of failedImages)if(!old.isConnected)failedImages.delete(old);if(failedImages.size>=100)failedImages.delete(failedImages.values().next().value);failedImages.add(event.target);window.MMTechnical.record('menu_failed');}
  }else if(event.target===window)window.MMTechnical.record('javascript_failed');
 },true);
 window.addEventListener?.('online',()=>{for(const image of failedImages){if(image.isConnected)image.src=image.getAttribute('src');}failedImages.clear();});
 function bounded(task,ms,code){
  let timer;return Promise.race([Promise.resolve(task),new Promise((_,reject)=>{timer=setTimeout(()=>{window.MMTechnical.record(code);reject(Error('Сервер отвечает слишком долго. Проверьте интернет и повторите с той же корзиной — дубликат не создастся.'));},ms);})]).finally(()=>clearTimeout(timer));
 }
 async function timedFetch(url,init={}){
  const controller=new AbortController();const abort=()=>controller.abort();
  if(init.signal?.aborted)abort();else init.signal?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,15000);
  try{
   const response=await fetch(url,{...init,signal:controller.signal});
   // fetch resolves at headers. Keep the deadline until the entire JSON/body arrives.
   const body=await response.arrayBuffer();
   return new Response([101,204,205,304].includes(response.status)?null:body,{status:response.status,statusText:response.statusText,headers:response.headers});
  }catch(e){window.MMTechnical.record(controller.signal.aborted?'network_timeout':'network_failed');throw e;}
  finally{clearTimeout(timer);init.signal?.removeEventListener('abort',abort);}
 }
 if(c?.enabled&&c.deploymentMode==='test'){document.addEventListener('DOMContentLoaded',()=>{const note=document.createElement('p');note.id='mm-test-banner';note.textContent='ТЕСТОВАЯ ВЕРСИЯ. Только вымышленные данные. Рабочий сайт не переключён.';note.style.cssText='background:#fff1b8;color:#382700;padding:12px;margin:0;font:16px/1.5 system-ui;text-align:center';document.body.prepend(note);});}
 window.MM={
  enabled:!!c?.enabled,
  client(){
   if(!c?.enabled||!/^https:\/\/[a-z0-9.-]+$/.test(c.supabaseUrl)||!c.publishableKey)throw Error('Система кухни ещё не подключена');
   if(c.deploymentProfile==='ru'&&(/(^|\.)supabase\.co$/i.test(new URL(c.supabaseUrl).hostname)||c.captchaSiteKey))throw Error('Российский профиль: зарубежное облако и Cloudflare CAPTCHA не подключаются');
   if(!window.supabase)throw Error('Не удалось загрузить систему. Проверьте интернет');
   return client??=supabase.createClient(c.supabaseUrl,c.publishableKey,{global:{fetch:timedFetch},auth:{detectSessionInUrl:false,...(this.databaseGuest()?{persistSession:false,autoRefreshToken:false,storageKey:'mm-capability-sdk'}:{persistSession:!window.MISSMAKI_KIOSK,autoRefreshToken:true,storageKey:location.pathname.startsWith('/kitchen')?'mm-staff':'mm-customer'})}});
  },
  resetKioskCustomer(){
   if(!window.MISSMAKI_KIOSK||this.databaseGuest()||location.pathname.startsWith('/kitchen'))throw Error('Смена сессии доступна только киоску');
   // Only after the previous customer's kitchen reply. No auth admin privileges,
   // no untrusted kiosk exemption in SQL, and no reuse of another buyer's session.
   client?.auth.stopAutoRefresh?.();client=null;this._signing=null;
  },
  async captcha(){
   if(c.deploymentProfile==='ru'){if(c.captchaSiteKey)throw Error('Для российского профиля настройте защиту на российском сервере');return undefined;}
   if(!c.captchaSiteKey)return undefined;
   if(!window.turnstile){await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';script.onload=resolve;script.onerror=()=>reject(Error('Не удалось загрузить проверку. Повторите попытку'));document.head.append(script);});}
   return new Promise((resolve,reject)=>{
    const dialog=document.createElement('dialog');const title=document.createElement('p');title.textContent='Подтвердите, что вы человек';const target=document.createElement('div');const close=document.createElement('button');close.textContent='Отмена';dialog.append(title,target,close);document.body.append(dialog);dialog.showModal();
    let widget;let ended=false;const finish=(error,token)=>{if(ended)return;ended=true;clearTimeout(timer);if(widget!==undefined)turnstile.remove(widget);dialog.close();dialog.remove();error?reject(error):resolve(token);};
    const timer=setTimeout(()=>finish(Error('Проверка не завершена. Повторите попытку')),120000);
    close.onclick=()=>finish(Error('Проверка отменена'));dialog.oncancel=e=>{e.preventDefault();finish(Error('Проверка отменена'));};
    widget=turnstile.render(target,{sitekey:c.captchaSiteKey,callback:token=>finish(null,token),'error-callback':()=>finish(Error('Не удалось пройти проверку')),'expired-callback':()=>finish(Error('Проверка истекла. Повторите попытку'))});
   });
  },
  async customer(){if(this._signing)return this._signing;this._signing=bounded((async()=>{const s=this.client();if(this.databaseGuest()){if(navigator.locks)await navigator.locks.request('mm-guest-session',()=>this.ensureGuest());else await this.ensureGuest();return s;}const {data,error}=await bounded(s.auth.getSession(),15000,'session_timeout');if(error)throw error;if(!data.session){const r=await this.signInAnonymous(s);if(r.error){if((r.error.code==='anonymous_provider_disabled'||/anonymous sign-ins are disabled/i.test(r.error.message||'')))throw Error('Приём тестовых заказов пока недоступен: в базе отключён анонимный вход покупателей. Заказ не отправлен.');throw r.error;}}return s;})(),120000,'session_timeout');try{return await this._signing;}finally{this._signing=null;}},
  async signInAnonymous(s){
   const r=typeof s.rpc==='function'?await s.rpc('auth_signup_challenge',{}):{data:null,error:{code:'PGRST202'}};
   if(r.error&&r.error.code!=='PGRST202')throw Error('Не удалось проверить вход. Попробуйте позже.');
   if(!r.data){if(c.authProofRequired)throw Error('Серверная защита ещё не установлена. Заказ не отправлен.');return s.auth.signInAnonymously({options:{captchaToken:await this.captcha()}});}
   const solution=await this.solve(r.data);
   return s.auth.signInAnonymously({options:{data:{mm_proof:{challenge:r.data,solution}}}});
  },
    databaseGuest(){return c?.guestMode==='database-token'&&!location.pathname.startsWith('/kitchen');},
  guestRecord(){try{const r=JSON.parse(localStorage.getItem('mm-guest-session'));return r?.project===c.supabaseUrl&&/^[a-f0-9]{64}$/.test(r?.token)?r:null;}catch{return null;}},
  storeGuest(record){localStorage.setItem('mm-guest-session',JSON.stringify({...record,project:c.supabaseUrl}));},
  async sandboxGuest(){
   const sandbox=Object.create(this);let record=null;sandbox._signing=null;
   const sdk=supabase.createClient(c.supabaseUrl,c.publishableKey,{global:{fetch:timedFetch},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'mm-guest-probe-'+MMCompat.uuid()}});
   sandbox.client=()=>sdk;sandbox.databaseGuest=()=>true;sandbox.guestRecord=()=>record;sandbox.storeGuest=r=>{record=r;};
   await sandbox.ensureGuest();return sandbox;
  },
  async solve(challenge){
   return new Promise((resolve,reject)=>{
    const worker=new Worker('/shared/guest-pow-worker.mjs',{type:'module'});
    const finish=(err,value)=>{clearTimeout(timer);worker.terminate();err?reject(err):resolve(value);};
    const timer=setTimeout(()=>finish(Error('Проверка отправки заняла слишком долго. Повторите попытку')),90000);
    worker.onmessage=e=>e.data.error?finish(Error(e.data.error)):finish(null,e.data.solution);
    worker.onerror=()=>finish(Error('Не удалось проверить отправку. Откройте тестовую HTTPS-версию и повторите'));
    worker.postMessage(challenge);
   });
  },
  async rawRpc(name,args={}){if(window.MISSMAKI_KIOSK&&(name==='create_order_with_gift'||args.p_gift!=null||args.p?.giftFingerprint))throw Error('Подарки доступны только на основном сайте с личного устройства');const {data,error}=await this.client().rpc(name,args);if(error){if(error.code==='PGRST202'&&name.startsWith('guest_'))throw Error('В тестовой базе ещё не подключён модуль гостевых заказов (миграция 003). Заказ не отправлен.');throw error;}return data;},
  async guestProof(token,scope,request=null,payload={}){
   const challenge=await this.rawRpc('guest_challenge',{p_token:token,p_scope:scope,p_request:request,p_payload:payload});
   return {p_challenge:challenge,p_solution:await this.solve(challenge)};
  },
  async ensureGuest(){
   let record=this.guestRecord();
   if(record?.expiresAt&&new Date(record.expiresAt).getTime()>Date.now()+60000)return;
   if(record?.expiresAt)record=null;
   if(!record){record={token:Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join(''),expiresAt:null};this.storeGuest(record);}
   const proof=await this.guestProof(record.token,'session');
   const result=await this.rawRpc('guest_session',{p_token:record.token,...proof});
   if(!result?.ok)throw Error('Не удалось создать защищённую гостевую сессию');
   if(this.guestRecord()?.token!==record.token)throw Error('Сессия обновилась в другой вкладке. Повторите отправку');
   this.storeGuest({token:record.token,expiresAt:result.expiresAt});
  },
  async hasCustomer(){if(this.databaseGuest())return !!this.guestRecord();const {data,error}=await bounded(this.client().auth.getSession(),15000,'session_timeout');if(error)throw error;return !!data.session;},
  async order(request){
   await this.customer();
   if(this.databaseGuest())return this.rawRpc('guest_order',{p_token:this.guestRecord().token,p_request:request});
   // Replace the existing read, never add another polling loop. Older servers
   // retain their previous screen until the additive timing API is installed.
   if(window.MMOrderTiming&&this._orderTiming!==false){
    const started=performance.now();
    try{
     const state=await this.rawRpc('customer_order_state',{p_request:request});
     if(state?.version===14&&Object.prototype.hasOwnProperty.call(state,'order')){
      this.orderClock??=MMOrderTiming.createClock();
      if(!this.orderClock.sample(state.server_now,started,performance.now()))throw Error('Не удалось сверить время с кухней. Проверяем соединение.');
      if(document.hidden)this.orderClock.pause();
      this._orderTiming=true;return state.order?{...state.order,server_now:state.server_now}:null;
     }
     if(this._orderTiming)throw Error('Не удалось получить подтверждение кухни. Проверяем соединение.');
     this._orderTiming=false;
    }catch(error){if(error?.code==='PGRST202')this._orderTiming=false;else throw error;}
   }
   let result=await this.client().from('orders').select('number,status,minutes,fulfillment,timing,requested_date,requested_time,pickup_number,total,items,is_test').eq('request_id',request).maybeSingle();
   // Backward compatibility before migration 008 is approved and installed.
   if(['42703','PGRST204'].includes(result.error?.code))result=await this.client().from('orders').select('number,status,minutes').eq('request_id',request).maybeSingle();
   if(result.error)throw result.error;return result.data;
  },
  orderMessage(data,now=new Date(),{showPickupCell=true}={}){
   const pickup=data.fulfillment==='pickup',preorder=data.timing==='preorder';
   if(data.status==='rejected')return 'ВАШ ЗАКАЗ НЕ ПРИНЯТ.\nК сожалению, сейчас мы не можем выполнить Ваш заказ. Приносим свои извинения.';
   if(data.status==='completed')return `ЗАКАЗ №${data.number} ВЫПОЛНЕН.`;
   if(data.status!=='accepted')return 'ВАШ ЗАКАЗ ОТПРАВЛЕН!\n\nСпасибо, что выбрали MissMaki!\n\nОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ ЗАКАЗА.\n\nНе закрывайте и не обновляйте страницу, не блокируйте экран телефона. Подтверждение заказа и время готовности появятся здесь автоматически.';
   let message;
   if(preorder){
    const date=data.requested_date||'',time=(data.requested_time||'').slice(0,5);
    const when=time+(date?' '+date.split('-').reverse().join('.'):'');
    message='ВАШ ПРЕДЗАКАЗ ПРИНЯТ!\n'+(pickup?`Будет готов к ${when}.\nБудем Вас ждать!`:`Доставим к ${when}.`);
   }else message='ВАШ ЗАКАЗ ПРИНЯТ!\n'+(pickup?`Будет готов через ${data.minutes} минут.\nБудем Вас ждать!`:`Доставим в течение ${data.minutes} минут.`);
   if(pickup&&Number.isInteger(data.pickup_number)&&data.pickup_number>=1&&data.pickup_number<=6){
    if(showPickupCell)message+=`\n\nЯчейка самовывоза: №${data.pickup_number}`;
    message+='\nОплата при получении на кассе.';
   }
   return message;
  },
  async rpc(name,args={}){
   if(!this.databaseGuest()||name==='public_reviews')return this.rawRpc(name,args);
   if(name==='availability')return this.rawRpc('guest_availability',args);
   if(name==='my_reviews'){if(!this.guestRecord())return [];return this.rawRpc('guest_my_reviews',{p_token:this.guestRecord().token});}
   if(name==='create_order'||name==='submit_review'){
    await this.customer();const token=this.guestRecord().token;const review=name==='submit_review';
    const payload=review?{name:args.p_name,rating:args.p_rating,body:args.p_body,consent:args.p_consent}:args.p;
    const proof=await this.guestProof(token,review?'review':'order',args.p_request,payload);
    const result=await this.rawRpc(review?'guest_submit_review':'guest_create_order',{...args,p_token:token,...proof});
    if(result?.ok===false)throw Error(result.message||'Не удалось сохранить данные');
    return review?result.id:result;
   }
   return this.rawRpc(name,args);
  },
  subscribe(refresh,health,{interval=3000,realtime=true,tables=['orders','reviews']}={}){
   let running=false,stopped=false,last=Date.now();
   const tick=async()=>{if(running||stopped)return;running=true;try{await refresh();last=Date.now();health?.(true);}catch(e){health?.(false,e);}finally{running=false;}};
   const sdk=this.databaseGuest()||!realtime?null:this.client();let ch=sdk?.channel('mm-'+MMCompat.uuid());
   if(ch){for(const table of tables)ch=ch.on('postgres_changes',{event:'*',schema:'public',table},tick);ch=ch.subscribe(state=>{if(state==='SUBSCRIBED')tick();});}
   const timer=setInterval(()=>{if(Date.now()-last>Math.max(15000,interval*2))health?.(false,Error('Давно нет ответа сервера'));tick();},interval);const online=()=>tick();const visible=()=>{if(!document.hidden)tick();};window.addEventListener('online',online);document.addEventListener('visibilitychange',visible);tick();
   return ()=>{stopped=true;clearInterval(timer);if(ch)sdk.removeChannel(ch);window.removeEventListener('online',online);document.removeEventListener('visibilitychange',visible);};
  }
 };
})();
