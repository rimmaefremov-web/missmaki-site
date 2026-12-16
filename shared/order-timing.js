/* Pure customer-display timing. Never writes orders, statuses or print jobs. */
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.MMOrderTiming=api;
})(typeof globalThis!=='undefined'?globalThis:this,()=>{
 'use strict';
 const zone='Europe/Moscow',minute=60000;
 const instant=value=>typeof value==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)&&Number.isFinite(Date.parse(value))?Date.parse(value):null;
 function scheduled(date,time){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date||'')||!/^\d{2}:\d{2}(?::00)?$/.test(time||''))return null;
  const iso=date+'T'+time.slice(0,5)+':00+03:00',ms=instant(iso);
  if(ms===null)return null;
  const d=new Date(ms+180*minute);return d.toISOString().slice(0,16)===date+'T'+time.slice(0,5)?ms:null;
 }
 function deadline(order){
  if(!['accepted','completed'].includes(order.status))return null;
  // The chosen preorder slot is authoritative; acceptance must never move it.
  if(order.timing==='preorder')return scheduled(order.requested_date,order.requested_time);
  const saved=instant(order.ready_at);if(saved!==null)return saved;
  const accepted=instant(order.accepted_at);
  return accepted!==null&&[15,30,45,60,90,120,150,180].includes(order.minutes)?accepted+order.minutes*minute:null;
 }
 function day(ms){return new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(ms);}
 function describe(order,now){
  const pickup=order.fulfillment==='pickup',due=deadline(order),validNow=Number.isFinite(now);
  const phase=order.status==='rejected'?'rejected':order.status==='completed'?(pickup?'pickup-ready':'delivery-completed'):order.status!=='accepted'?'waiting':pickup&&due!==null&&validNow&&now>=due?'pickup-ready':'accepted';
  const remaining=due!==null&&validNow?Math.max(0,due-now):null;
  const start=instant(order.accepted_at),duration=due!==null&&start!==null&&due>start?due-start:null;
  const cell=pickup&&Number.isInteger(order.pickup_number)&&order.pickup_number>=1&&order.pickup_number<=6?order.pickup_number:null;
  const number=Number(order.number);
  return Object.freeze({phase,pickup,number:Number.isSafeInteger(number)&&number>0?number:null,cell,
   due,time:due===null?null:new Intl.DateTimeFormat('ru-RU',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(due),
   date:due!==null&&(!validNow||day(due)!==day(now))?new Intl.DateTimeFormat('ru-RU',{timeZone:zone,day:'2-digit',month:'2-digit',year:'numeric'}).format(due):null,
   minutes:remaining===null?null:Math.ceil(remaining/minute),fraction:remaining!==null&&duration!==null?Math.min(1,remaining/duration):null,
   showTimer:phase==='accepted'&&remaining!==null,
   // Expiry is a customer-display state only. Delivery is never delivered by a timer.
   status:order.status});
 }
 function createClock({monotonic=()=>performance.now(),wall=()=>Date.now()}={}){
  let base=null,anchor=0,paused=null;
  return Object.freeze({sample(serverNow,started=monotonic(),received=monotonic()){
   const value=instant(serverNow);if(value===null||!Number.isFinite(started)||!Number.isFinite(received)||received<started||received-started>15000)return false;
   base=value+(received-started)/2;anchor=received;
   if(paused)paused={server:base,tick:received,wall:wall()};return true;
  },now(){return base===null?null:base+Math.max(0,monotonic()-anchor);},
  pause(){if(base!==null&&!paused)paused={server:base+Math.max(0,monotonic()-anchor),tick:monotonic(),wall:wall()};},
  resume(){
   // Some mobile monotonic clocks stop during device sleep. Bridge that gap
   // from the last server anchor, then the existing foreground poll resyncs it.
   if(paused){const tick=monotonic(),elapsed=Math.max(0,tick-paused.tick),slept=wall()-paused.wall;
    base=paused.server+Math.max(elapsed,slept>=0&&slept<=32*86400000?slept:0);anchor=tick;paused=null;
   }
  }});
 }
 return Object.freeze({describe,deadline,createClock});
});
