/* Revalidate the static document, never customer data. Preserve every active flow. */
(()=>{
 'use strict';
 if(window.MISSMAKI_KIOSK||window.parent!==window)return;
 const loaded=Date.parse(document.lastModified),idle=30000,period=300000;
 if(!Number.isFinite(loaded))return;
 let activity=Date.now(),checking=false,reloading=false;
 const touch=()=>{activity=Date.now();};
 for(const event of ['pointerdown','keydown','input','change','scroll'])document.addEventListener(event,touch,{capture:true,passive:true});
 function safe(){
  if(document.hidden||document.readyState==='loading'||Date.now()-activity<idle||reloading)return false;
  if(typeof cart==='undefined'||Object.keys(cart).length||typeof busy!=='undefined'&&busy||window.MM?._signing)return false;
  if(document.documentElement.dataset.mmOrderWaiting==='true'||document.getElementById('status')?.classList.contains('order-screen'))return false;
  if(document.querySelector('dialog[open],#send[data-mm-preparing],#mm-gift canvas')||document.getElementById('review-send')?.disabled)return false;
  if(document.activeElement?.matches('input,textarea,select'))return false;
  for(const field of document.querySelectorAll('#order input,#order textarea,#order select,#review-form input,#review-form textarea,#review-form select,#mm-gift textarea')){
   if(['checkbox','radio'].includes(field.type)){if(field.checked!==field.defaultChecked)return false;}
   else if(field.tagName==='SELECT'){if(field.value!==(field.querySelector('option[selected]')?.value??field.options[0]?.value??''))return false;}
   else if(field.value!==(field.defaultValue||''))return false;
  }
  try{if(localStorage.getItem('mm-pending-submission'))return false;}catch(e){return false;}
  return true;
 }
 async function check(){
  if(checking||!safe())return;
  checking=true;const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
  try{
   const response=await fetch(new URL('index.html',location.href),{method:'HEAD',mode:'same-origin',cache:'no-cache',referrerPolicy:'no-referrer',signal:controller.signal});
   const modified=Date.parse(response.headers.get('Last-Modified'));
   if(!response.ok||!Number.isFinite(modified)||modified<=loaded||!safe())return;
   // Avoid a reload loop while an edge cache finishes propagating a release.
   const key='mm-version-reload';const previous=JSON.parse(sessionStorage.getItem(key)||'null');
   if(previous?.modified===modified&&Date.now()-previous.at<period)return;
   sessionStorage.setItem(key,JSON.stringify({modified,at:Date.now()}));
   reloading=true;location.reload();
  }catch(e){/* Offline, blocked storage or failed checks never block ordering. */}
  finally{clearTimeout(timer);checking=false;}
 }
 setTimeout(check,35000);setInterval(check,period);
 window.addEventListener('online',check);window.addEventListener('pageshow',check);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)check();});
})();
