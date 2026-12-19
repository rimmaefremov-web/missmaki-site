// Loaded after kitchen.js; controls are hidden until an authorised admin connects.
(()=>{
 const el=document.getElementById('mm-push'),status=document.getElementById('mm-push-status');
 if(!el||!status||!window.MM)return;
 const on=el.querySelector('[data-push-on]'),off=el.querySelector('[data-push-off]'),test=el.querySelector('[data-push-test]');
 let config=null,reg=null;
 const supported=()=>('serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window);
 const message=t=>{status.textContent=t;};
 const standalone=()=>window.matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
 const keyBytes=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));
 async function current(){reg=await navigator.serviceWorker.getRegistration('/kitchen/');return reg&&await reg.pushManager.getSubscription();}
 async function setup(){
  try{
   config=await MM.rpc('mm_push_config');
   el.hidden=!config?.enabled;
   if(el.hidden)return;
   if(!supported()||!standalone()){message('На iPhone добавьте кухню на экран «Домой» и откройте с иконки.');on.disabled=off.disabled=test.disabled=true;return;}
   const sub=await current();on.disabled=!!sub;off.disabled=test.disabled=!sub;
   message(sub?'Уведомления подключены на этом устройстве.':'Нажмите «Включить уведомления».');
  }catch(_){el.hidden=true;}
 }
 async function run(fn){on.disabled=off.disabled=test.disabled=true;try{await fn();}catch(e){message(e?.message||'Проверьте соединение и повторите.');}finally{try{const sub=await current();on.disabled=!!sub;off.disabled=test.disabled=!sub;}catch(_){on.disabled=false;}}}
 on.onclick=()=>{
  // Request directly in the user gesture, before network calls.
  const permission=Notification.requestPermission();
  run(async()=>{
   if(await permission!=='granted')throw Error('Разрешите уведомления в настройках iPhone.');
   await current();if(!reg?.active||reg.waiting)throw Error('Закройте кухню и откройте снова для обновления.');
   const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(config.key)});
   try{await MM.rpc('mm_push_enroll',{p_subscription:sub.toJSON()});}catch(e){await sub.unsubscribe();throw e;}
   message('Подключено. Отправьте проверочное уведомление.');
  });
 };
 off.onclick=()=>run(async()=>{const sub=await current();if(sub){await MM.rpc('mm_push_disable',{p_endpoint:sub.endpoint});await sub.unsubscribe();}message('Уведомления отключены.');});
 test.onclick=()=>run(async()=>{const sub=await current();if(!sub)throw Error('Сначала подключите уведомления.');await MM.rpc('mm_push_test',{p_endpoint:sub.endpoint});message('Проверка поставлена в очередь, ожидайте до минуты.');});
 window.MMPushDisable=async()=>{if(!supported())return;const sub=await current();if(sub){try{await MM.rpc('mm_push_disable',{p_endpoint:sub.endpoint});}finally{await sub.unsubscribe();}}};
 const workspace=document.getElementById('workspace');
 new MutationObserver(()=>{if(workspace.hidden)el.hidden=true;else setup();}).observe(workspace,{attributes:true,attributeFilter:['hidden']});
 if(!workspace.hidden)setup();
})();