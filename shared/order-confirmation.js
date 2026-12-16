/* Customer display only. All status changes remain server-authorized kitchen actions. */
(()=>{
 'use strict';
 const element=(tag,text,className)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n;};
 function divider(){const n=element('div',undefined,'confirmation-divider');n.setAttribute('aria-hidden','true');n.append(element('span'));return n;}
 function create(host,clock){
  let order,key,timer,connected=true;
  host.classList.add('mm-confirmation');host.setAttribute('role','status');host.setAttribute('aria-live','polite');
  function draw(){
   if(!order)return;
   const state=MMOrderTiming.describe(order,clock.now());
   const next=JSON.stringify({...state,fraction:undefined,minutes:undefined});
   if(next!==key){
    key=next;host.replaceChildren();host.dataset.phase=state.phase;
    const brand=element('div',undefined,'confirmation-brand');brand.append(element('div','MissMaki'),element('small','SUSHI & ROLLS'));host.append(brand);
    const frame=element('div',undefined,'confirmation-frame'),header=element('div',undefined,'mm-confirmation-numbers');
    const number=element('strong',state.number?'ЗАКАЗ № '+state.number:'ЗАКАЗ');number.id='confirmation-order-number';header.append(number);
    if(state.pickup&&state.cell){const cell=element('strong','ЯЧЕЙКА № '+state.cell);cell.id='confirmation-cell-number';header.append(element('span','|'),cell);}
    frame.append(header);
    if(state.pickup&&state.cell)frame.append(element('p','Сфотографируйте номер заказа и запомните номер ячейки','mm-confirmation-reminder'));
    frame.append(divider());
    if(state.phase==='pickup-ready'){
     const ready=element('div',undefined,'confirmation-ready-panel'),mark=element('div',undefined,'mm-confirmation-ready');mark.setAttribute('aria-hidden','true');
     mark.innerHTML='<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44"/><path d="M26 51 43 68 75 32"/></svg>';
     const copy=element('div');copy.append(element('h2','ВАШ ЗАКАЗ ГОТОВ!'),element('p','Уже ждём вас в MissMaki!'));ready.append(mark,copy);frame.append(ready);
    }else if(state.phase==='accepted'){
     if(state.due!==null){
      const timing=element('div',undefined,'mm-confirmation-timing'),estimate=element('div',undefined,'mm-confirmation-estimate'),heading=element('h2');
      if(!state.pickup)heading.append(element('span','ДОСТАВИМ ','confirmation-deliver'));
      heading.append(element('span','ОРИЕНТИРОВОЧНО К ','confirmation-approximate'),element('strong',state.time,'confirmation-time'));estimate.append(heading);
      if(state.date)estimate.append(element('p',state.date,'confirmation-date'));
      if(!state.pickup)estimate.append(element('small','±15 мин','confirmation-tolerance'));
      timing.append(estimate);
      if(state.showTimer){
       const countdown=element('div',undefined,'mm-confirmation-countdown');countdown.append(element('h3','ДО ГОТОВНОСТИ'));
       const ring=element('div',undefined,'mm-confirmation-ring');
       ring.innerHTML='<svg viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-track" cx="60" cy="60" r="52"/><circle class="ring-progress" cx="60" cy="60" r="52" pathLength="1"/></svg><span class="mm-confirmation-minutes"></span><span class="confirmation-minute-unit" aria-hidden="true">МИН</span>';
       countdown.append(ring);timing.append(countdown);
      }
      frame.append(timing);
     }else frame.append(element('h2','ВАШ ЗАКАЗ ПРИНЯТ!'),element('p','Ожидайте времени от кухни.'));
    }else if(state.phase==='delivery-completed')frame.append(element('h2','ЗАКАЗ ВЫПОЛНЕН.'));
    else if(state.phase==='rejected')frame.append(element('h2','ВАШ ЗАКАЗ НЕ ПРИНЯТ.'),element('p','К сожалению, сейчас мы не можем выполнить Ваш заказ. Приносим свои извинения.'));
    else frame.append(element('h2','ВАШ ЗАКАЗ ОТПРАВЛЕН!'),element('p','Спасибо, что выбрали MissMaki!'),element('h3','ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ ЗАКАЗА.'),element('p','Не закрывайте и не обновляйте страницу, не блокируйте экран телефона. Подтверждение заказа и время готовности появятся здесь автоматически.'));
    if(state.pickup&&['accepted','pickup-ready'].includes(state.phase)){
     frame.append(divider());const address=element('address'),pin=element('div',undefined,'confirmation-pin');pin.setAttribute('aria-hidden','true');pin.innerHTML='<svg viewBox="0 0 48 64"><path d="M24 60S5 35 5 24a19 19 0 0 1 38 0c0 11-19 36-19 36Z"/><circle cx="24" cy="24" r="7"/></svg>';
     const copy=element('div');copy.append(element('strong','Самовывоз'),element('p','п. Южный, ул. Северная, 16/1'),element('p','Отдел MissMaki'));address.append(pin,copy);frame.append(address,element('p','Находимся прямо на въезде на парковку.','confirmation-directions'));
    }
    const connection=element('p','Нет связи с кухней. Статус проверим после восстановления интернета. Не отправляйте заказ повторно.','confirmation-connection');connection.hidden=connected;frame.append(connection);host.append(frame);
   }
   const count=host.querySelector('.mm-confirmation-minutes'),ring=host.querySelector('.ring-progress');
   if(count&&count.textContent!==String(state.minutes)){count.textContent=state.minutes;count.setAttribute('aria-label','Осталось минут: '+state.minutes);}
   if(ring){ring.style.strokeDashoffset=String(1-(state.fraction??0));ring.style.visibility=state.fraction===null?'hidden':'visible';}
   if(!state.showTimer&&timer){clearInterval(timer);timer=null;}
  }
  function visible(){if(document.hidden)clock.pause();else{clock.resume();draw();}}
  function pageshow(){clock.resume();draw();}
  document.addEventListener('visibilitychange',visible);window.addEventListener('pageshow',pageshow);
  return Object.freeze({update(data){order=data;draw();if(MMOrderTiming.describe(order,clock.now()).showTimer&&!timer)timer=setInterval(draw,1000);},tick:draw,
   connection(ok){connected=ok;const n=host.querySelector('.confirmation-connection');if(n)n.hidden=ok;},
   destroy(){clearInterval(timer);timer=null;order=null;host.replaceChildren();host.classList.remove('mm-confirmation');document.removeEventListener('visibilitychange',visible);window.removeEventListener('pageshow',pageshow);}});
 }
 window.MMOrderConfirmation=Object.freeze({create});
})();
