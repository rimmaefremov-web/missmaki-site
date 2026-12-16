/* MM_PHONE_BUNDLE_START */
/* One phone rule for the storefront and the isolated kiosk form. */
(function(root){
 'use strict';
 if(root.MMPhone)return;
 const message='Пожалуйста, введите не менее 10 цифр номера телефона';
 const count=value=>(String(value??'').match(/[0-9]/g)||[]).length;
 const valid=(value,required=true)=>(!required&&String(value??'').trim()==='')||count(value)>=10;
 function required(){return root.document.querySelector('input[name="fulfillment"]:checked')?.value!=='pickup';}
 function errorNode(field){let n=root.document.getElementById('phone-error');if(!n){n=root.document.createElement('p');n.id='phone-error';n.setAttribute('role','alert');n.style.cssText='font-size:14px;font-weight:600;line-height:1.5;margin:4px 0 12px;color:#222';n.hidden=true;field.after(n);const ids=new Set((field.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean));ids.add(n.id);field.setAttribute('aria-describedby',[...ids].join(' '));}return n;}
 function clear(field){const n=errorNode(field);n.hidden=true;n.textContent='';field.removeAttribute('aria-invalid');}
 function checkField(){const field=root.document.getElementById('phone');if(!field)return true;
  if(valid(field.value,required())){clear(field);return true;}
  const n=errorNode(field);n.textContent=message;n.hidden=false;field.setAttribute('aria-invalid','true');field.focus();field.scrollIntoView({behavior:'smooth',block:'center'});return false;
 }
 function init(){const field=root.document.getElementById('phone');if(!field)return;for(const attr of ['pattern','maxlength','minlength'])field.removeAttribute(attr);
  errorNode(field);field.addEventListener('input',()=>{if(valid(field.value,required()))clear(field);});
  root.document.addEventListener('change',e=>{if(e.target.name==='fulfillment'&&valid(field.value,required()))clear(field);});
 }
 root.MMPhone=Object.freeze({minDigits:10,count,valid,message,checkField});
 if(root.document){if(root.document.readyState==='loading')root.document.addEventListener('DOMContentLoaded',init,{once:true});else init();}
})(typeof window!=='undefined'?window:globalThis);
/* MM_PHONE_BUNDLE_END */
/* Loaded after the existing site script. Only enabled configuration changes transport. */
if(window.MM?.enabled){
 const originalCheckout=checkout;
 const analytics=(name,...args)=>{try{window.MMAnalytics?.[name]?.(...args);}catch(e){}};
 const screen=document.getElementById('status'),paymentInfo=document.getElementById('payment-info');
 screen.setAttribute('role','status');screen.setAttribute('aria-live','polite');
 for(const n of paymentInfo.querySelectorAll(':scope > h3,:scope > p'))n.hidden=true;
 const pickup = document.createElement('section');
 pickup.id = 'pickup-confirmation';
 pickup.hidden = true;
 pickup.setAttribute('aria-label', 'Данные для получения заказа');
 pickup.setAttribute('aria-live', 'polite');
 pickup.innerHTML = `
  <dl class="pickup-numbers">
   <div><dt>Номер заказа</dt><dd id="pickup-order-number"></dd></div>
   <div><dt>Номер ячейки</dt><dd id="pickup-cell-number"></dd></div>
  </dl>
  <div class="pickup-reminder">
   <span aria-hidden="true">📷</span>
   <div><strong>Запомните или сфотографируйте номер заказа и номер ячейки.</strong>
    <p>Эти данные пригодятся при получении заказа.</p></div>
  </div>`;
 const [orderNumber, cellNumber] = pickup.querySelectorAll('dd');
 const confirmation=document.createElement('section');confirmation.id='order-confirmation';confirmation.hidden=true;
 let confirmationView;
 function resetConfirmation(){confirmationView?.destroy();confirmationView=null;confirmation.hidden=true;screen.style.display='';}
 const orderTarget=()=>confirmation.hidden?screen:confirmation;
 screen.after(confirmation,pickup,paymentInfo);
 const screenStyle=document.createElement('style');screenStyle.textContent=`
 #status.order-screen{display:block;background:#DDF3D8;color:#000!important;font-size:clamp(21px,4.8vw,30px);font-weight:800;line-height:1.4;text-align:center;border-radius:20px;padding:22px 16px;margin:20px 0;scroll-margin-top:76px;scroll-margin-bottom:100px;white-space:pre-line;overflow-wrap:anywhere}
 #status.order-screen::after{content:none}
 #status.order-screen[data-waiting="true"]::after{content:"";display:block;width:38px;height:38px;margin:16px auto 0;border:5px solid #0003;border-top-color:#000;border-radius:50%;animation:mm-order-wait 1.2s linear infinite}
 #pickup-confirmation{margin:0 0 20px;padding:clamp(12px,3vw,20px);border:1px solid #dfd2c4;border-radius:20px;background:#fffaf4;color:#2b211b}
 #pickup-confirmation[hidden]{display:none}
 .pickup-numbers{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:0 0 12px;text-align:center}
 .pickup-numbers>div{padding:8px 4px;background:#fff;border:1px solid #e8ddd2;border-radius:12px}
 .pickup-numbers dt{font-size:clamp(13px,3.4vw,17px);font-weight:700;line-height:1.3}
 .pickup-numbers dd{margin:2px 0 0;font-size:clamp(26px,7vw,44px);font-weight:800;line-height:1.12;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
 .pickup-reminder{display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border-radius:12px;background:#f3e9df;font-size:clamp(14px,3.5vw,17px);line-height:1.35}
 .pickup-reminder>span{font-size:20px;line-height:1.15}
 .pickup-reminder p{margin:4px 0 0}
 @keyframes mm-order-wait{to{transform:rotate(360deg)}}
 @media(prefers-reduced-motion:reduce){#status.order-screen[data-waiting="true"]::after{animation-duration:3s}}
 `;document.head.append(screenStyle);
 let waiting=false,wake,wakeRequest=false,lastOrder,watchVersion=0,kioskNeedsFreshSession=false;
 async function keepAwake(){
  if(!waiting||document.hidden||wake||wakeRequest||!navigator.wakeLock?.request)return;
  wakeRequest=true;try{const lock=await navigator.wakeLock.request('screen');if(!waiting||document.hidden){await lock.release();return;}wake=lock;lock.addEventListener('release',()=>{if(wake===lock)wake=null;});}catch(e){}finally{wakeRequest=false;}
 }
 function waitState(value){waiting=value;screen.dataset.waiting=String(value);document.documentElement.dataset.mmOrderWaiting=String(value);if(value)keepAwake();else if(wake){const lock=wake;wake=null;lock.release().catch(()=>{});}}
 function showOrder(data){
  const changed=lastOrder?.status!==data.status;
  lastOrder=data;
  if(window.MISSMAKI_KIOSK&&['accepted','rejected','completed'].includes(data.status))kioskNeedsFreshSession=true;
  if(data.server_now&&window.MMOrderConfirmation&&MM.orderClock){
   pickup.hidden=true;confirmation.hidden=false;screen.classList.add('order-screen');screen.style.display='none';
   confirmationView??=MMOrderConfirmation.create(confirmation,MM.orderClock);confirmationView.update(data);
   waitState(data.status==='new');paymentInfo.hidden=data.status==='rejected';document.getElementById('decision').style.display='none';
   if(changed)confirmation.scrollIntoView({behavior:'smooth',block:'start'});
   return;
  }
  resetConfirmation();
  const number=Number(data.number);
  const cell=data.pickup_number;
  const showPickup=data.status==='accepted'&&data.fulfillment==='pickup'&&
   Number.isSafeInteger(number)&&number>0&&Number.isInteger(cell)&&cell>=1&&cell<=6;
  const revealed=showPickup&&pickup.hidden;
  pickup.hidden=!showPickup;
  if(showPickup){
   if(orderNumber.textContent!==`№${number}`)orderNumber.textContent=`№${number}`;
   if(cellNumber.textContent!==`№${cell}`)cellNumber.textContent=`№${cell}`;
  }
  screen.classList.add('order-screen');
  const message=MM.orderMessage(data,undefined,{showPickupCell:!showPickup});
  if(screen.textContent!==message)screen.textContent=message;
  waitState(data.status==='new');
  paymentInfo.hidden=data.status==='rejected';
  document.getElementById('decision').style.display='none';
  if(changed||revealed)screen.scrollIntoView({behavior:'smooth',block:'start'});
 }
 window.MMOrderScreen={sent(){showOrder(lastOrder||{status:'new'});orderTarget().scrollIntoView({behavior:'smooth',block:'start'});}};
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)keepAwake();});
 window.addEventListener('pageshow',()=>{keepAwake();document.dispatchEvent(new Event('visibilitychange'));});
 window.addEventListener('pointerdown',()=>{if(waiting)keepAwake();},{passive:true});

 let stopWatching,stopReviews,lastSubmissionError;
 function subscribeReviews(){stopReviews?.();stopReviews=MM.subscribe(refreshReviews,undefined,{interval:30000,tables:['reviews']});}
 submit=async order=>{
  const mayRotate=kioskNeedsFreshSession&&!localStorage.getItem('mm-pending-submission');
  stopWatching?.();stopWatching=null;const submissionVersion=++watchVersion;
  let posted=false;
  lastSubmissionError=null;lastOrder=null;pickup.hidden=true;resetConfirmation();waitState(true);
  const {requestId,origin,...payload}=order;
  try{
  screen.textContent='Подключаемся к серверу. Пожалуйста, подождите…';
  screen.scrollIntoView({behavior:'smooth',block:'center'});
  if(mayRotate){stopReviews?.();MM.resetKioskCustomer();kioskNeedsFreshSession=false;document.getElementById('review-status').textContent='';}
  analytics('attempt',requestId,payload.fulfillment,payload.timing);
  localStorage.setItem('mm-pending-submission',JSON.stringify({requestId,payload}));
  localStorage.setItem('missmaki-active-order',requestId);
  await MM.customer();
  if(window.MISSMAKI_KIOSK)subscribeReviews();
  screen.textContent='Отправляем заказ. Пожалуйста, подождите…';
  const gift=payload.giftFingerprint?window.MMGift?.payload():null;
  posted=true;
  const result=await MM.rpc(payload.giftFingerprint?'create_order_with_gift':'create_order',payload.giftFingerprint?{p_request:requestId,p:payload,p_gift:gift}:{p_request:requestId,p:payload});
  if(result?.ok!==true||typeof result.id!=='string'||!result.id||!Number.isSafeInteger(Number(result.number))||Number(result.number)<1)throw Error('Сервер не подтвердил сохранение заказа. Повторите отправку с прежней корзиной.');
  window.MMGift?.reset();
  analytics('submitted',requestId,payload.fulfillment,payload.timing);
  try{window.MMOrderHistory?.record({number:Number(result.number),createdAt:new Date().toISOString(),fulfillment:payload.fulfillment,timing:payload.timing,requestedDate:payload.requestedDate,requestedTime:payload.requestedTime,items:payload.items.map(({sku,price,quantity})=>({sku,price,quantity})),delivery:payload.delivery,total:payload.total,birthdayGift:payload.birthdayGift===true});}catch(e){}

  localStorage.removeItem('mm-pending-submission');
  return result;
  }catch(e){window.MMTechnical?.record('checkout_failed');window.MMGift?.offerDiscard();lastSubmissionError=MMCompat.message(e);if(!lastOrder)waitState(false);screen.scrollIntoView({behavior:'smooth',block:'center'});
   // A lost POST response is ambiguous. Read back once the error is visible;
   // never automatically POST again, and ignore an older attempt's timer.
   if(posted)setTimeout(()=>{if(watchVersion===submissionVersion)watchOrder(requestId);},1000);
   throw e;}
 };
 jsonpGet=async params=>{await MM.customer();return MM.rpc('availability',{p_date:params.date,p_time:params.time});};
 let checkoutInProgress=false;
 checkout=async()=>{
  if(checkoutInProgress||busy)return;
  if(window.MISSMAKI_KIOSK&&lastOrder?.status==='new'&&!localStorage.getItem('mm-pending-submission')){showOrder(lastOrder);screen.scrollIntoView({behavior:'smooth',block:'center'});return;}
  if(window.MMPhone&&!MMPhone.checkField())return;
  const button=document.getElementById('send'),status=document.getElementById('status');
  const previousStatus=status.textContent,preparation='Подключаемся…';
  let preparing=false;
  const restore=()=>{
   if(!preparing)return;
   preparing=false;
   button.removeAttribute('data-mm-preparing');
   button.removeAttribute('aria-busy');
   updateHours();
   if(status.textContent===preparation)status.textContent=previousStatus;
  };
  checkoutInProgress=true;
  try{
   MMCompat.ensureCheckoutCrypto();
   preparing=true;button.setAttribute('data-mm-preparing','');button.setAttribute('aria-busy','true');
   button.disabled=true;button.textContent=preparation;status.textContent=preparation;
   await MM.customer();
   restore();
   await originalCheckout();
  }catch(e){
   const notSent=preparing;restore();
   status.textContent=notSent?'Заказ не отправлен. Корзина сохранена. '+MMCompat.message(e,'Проверьте интернет и повторите попытку.'):MMCompat.message(e);
  }finally{checkoutInProgress=false;if(!busy)window.MMGift?.release();}
 };
 watchOrder=id=>{
  if(!id)return;
  try{localStorage.setItem('missmaki-active-order',id);}catch(e){}
  stopWatching?.();if(!lastOrder)waitState(true);const version=++watchVersion;
  stopWatching=MM.subscribe(async()=>{
   const data=await MM.order(id);if(version!==watchVersion)return;
   if(!data){if(!lastOrder)screen.textContent=lastSubmissionError?'Не удалось подтвердить отправку. '+lastSubmissionError+' Повторите с той же корзиной.':'Проверяем сохранение заказа. Не отправляйте новый заказ.';return;}
   analytics('status',id,data);showOrder(data);
   if(['completed','rejected'].includes(data.status)){stopWatching?.();stopWatching=null;}
  },ok=>{if(version!==watchVersion)return;confirmationView?.connection(ok);if(!ok&&(!lastOrder||lastOrder.status==='new')){screen.textContent=(lastOrder?MM.orderMessage(lastOrder)+'\n\n':'')+'Нет связи с кухней. Сохранённый заказ проверим при восстановлении интернета. Не отправляйте новый заказ.';}});
 };

 const form=document.getElementById('review-form');
 const photo=document.getElementById('review-photos');photo.disabled=true;photo.closest('label').hidden=true;
 const consent=document.createElement('label');consent.style.cssText='display:flex;gap:10px;align-items:start;margin:16px 0';
 consent.innerHTML='<input type="checkbox" id="review-consent" required style="width:24px;height:24px;flex:none"><span>Согласен(на) на публикацию указанного имени, оценки и текста отзыва на missmaki.ru для всех посетителей до отзыва согласия. <a href="review-consent.html" target="_blank" rel="noopener">Условия согласия</a></span>';
 form.insertBefore(consent,document.getElementById('review-send'));
 let reviewBusy=false;
 submitReview=event=>{event.preventDefault();sendReview();return false;};
 async function sendReview(){
  if(reviewBusy||!form.reportValidity())return;
  reviewBusy=true;document.getElementById('review-send').disabled=true;
  const status=document.getElementById('review-status');
  try{
   await MM.customer();
   const values={p_name:document.getElementById('review-name').value.trim(),p_rating:Number(document.getElementById('review-rating').value),p_body:document.getElementById('review-text').value.trim(),p_consent:document.getElementById('review-consent').checked};
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(values)))),x=>x.toString(16).padStart(2,'0')).join('');
   const key='mm-review:'+hash;let request=localStorage.getItem(key);if(!request){request=MMCompat.uuid();localStorage.setItem(key,request);}
   await MM.rpc('submit_review',{...values,p_request:request});
   status.textContent='Ваш отзыв ожидает подтверждения';await refreshReviews();
  }catch(e){status.textContent=MMCompat.message(e,'Не удалось отправить отзыв. Проверьте интернет и повторите попытку.');}
  finally{reviewBusy=false;document.getElementById('review-send').disabled=false;}
 }
 async function refreshReviews(){
  const published=await MM.rpc('public_reviews');
  const mine=await MM.hasCustomer()?await MM.rpc('my_reviews'):[];
  const area=document.getElementById('published-reviews');area.replaceChildren();
  for(const r of published){const article=document.createElement('article');article.style.cssText='border:1px solid #ddd;border-radius:16px;padding:18px;margin:12px 0';const title=document.createElement('strong');title.textContent=r.name+' · '+'★'.repeat(r.rating);const text=document.createElement('p');text.textContent=r.body;const date=document.createElement('small');date.textContent=new Date(r.created_at).toLocaleString('ru-RU');article.append(title,text,date);area.append(article);}
  const last=mine[0];if(last)document.getElementById('review-status').textContent=last.status==='approved'?'Ваш отзыв опубликован':'Ваш отзыв ожидает подтверждения';
 }
 try{
  const draft=JSON.parse(localStorage.getItem('mm-pending-submission'));
  if(draft?.payload){const p=draft.payload;
   for(const [id,value] of [['name',p.name],['phone',p.phone],['area',p.area],['address',p.address],['comment',p.birthdayGift?(p.comment||'').split('\n').filter(line=>!line.startsWith('🎂 ПОДАРОЧНЫЙ РОЛЛ')).join('\n'):p.comment],['preorder-date',p.requestedDate],['preorder-time',p.requestedTime]]){const n=document.getElementById(id);if(n)n.value=value||'';}
   const methodInput=document.querySelector('input[name="fulfillment"][value="'+p.fulfillment+'"]');if(methodInput)methodInput.checked=true;
   const timingInput=document.querySelector('input[name="orderTiming"][value="'+p.timing+'"]');if(timingInput)timingInput.checked=true;
   document.getElementById('birthday-check').checked=!!p.birthdayGift;
   for(const item of p.items){const local=Object.keys(ORDER_SKUS).find(k=>ORDER_SKUS[k]===item.sku);if(local)cart[local]={...item,sku:local};}
   setMethod();updateTiming();if(p.requestedTime)document.getElementById('preorder-time').value=p.requestedTime;
  }
 }catch(e){document.getElementById('status').textContent='Не удалось восстановить черновик заказа. Свяжитесь с MissMaki перед новой отправкой.';}
 (async()=>{try{const active=localStorage.getItem('missmaki-active-order');if(active&&await MM.hasCustomer())watchOrder(active);}catch(e){document.getElementById('review-status').textContent=MMCompat.message(e,'Не удалось подключиться. Проверьте интернет и откройте сайт в Safari или Chrome.');}
 // Reviews are independent of checkout and do not need an orders realtime channel.
 subscribeReviews();})();
}
