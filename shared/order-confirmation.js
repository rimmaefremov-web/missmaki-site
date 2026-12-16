/* Isolated view prepared for review; not connected to production checkout. */
(()=>{
 'use strict';
 const element=(tag,text,className)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n;};
 function create(host,clock){
  let order,key,timer;
  host.classList.add('mm-confirmation');host.setAttribute('role','status');host.setAttribute('aria-live','polite');
  function draw(){
   if(!order)return;
   const state=MMOrderTiming.describe(order,clock.now());
   const next=JSON.stringify({...state,fraction:undefined,minutes:undefined});
   if(next!==key){
    key=next;host.replaceChildren();host.dataset.phase=state.phase;
    const header=element('div',undefined,'mm-confirmation-numbers');
    header.append(element('strong',state.number?'ЗАКАЗ № '+state.number:'ЗАКАЗ'));
    if(state.pickup&&state.cell)header.append(element('span','|'),element('strong','ЯЧЕЙКА № '+state.cell));
    host.append(header);
    if(state.pickup)host.append(element('p','Сфотографируйте номер заказа и запомните номер ячейки','mm-confirmation-reminder'));
    if(state.phase==='pickup-ready'){
     const mark=element('div','✓','mm-confirmation-ready');mark.setAttribute('aria-hidden','true');host.append(mark,element('h2','ВАШ ЗАКАЗ ГОТОВ!'),element('p','Уже ждём вас в MissMaki!'));
    }else if(state.phase==='accepted'){
     if(state.due!==null){
      const timing=element('div',undefined,'mm-confirmation-timing'),estimate=element('div',undefined,'mm-confirmation-estimate');
      estimate.append(element('h2',(state.pickup?'ОРИЕНТИРОВОЧНО К ':'ДОСТАВИМ ОРИЕНТИРОВОЧНО К ')+state.time));
      if(state.date)estimate.append(element('p',state.date));
      if(!state.pickup)estimate.append(element('small','±15 мин'));
      timing.append(estimate);
      if(state.showTimer){
       const countdown=element('div',undefined,'mm-confirmation-countdown');countdown.append(element('h3','ДО ГОТОВНОСТИ'));
       // SVG contains no customer content. Only a local animation, no request per tick.
       const ring=element('div',undefined,'mm-confirmation-ring');
       ring.innerHTML='<svg viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-track" cx="60" cy="60" r="54"/><circle class="ring-progress" cx="60" cy="60" r="54" pathLength="1"/></svg><span class="mm-confirmation-minutes"></span>';
       countdown.append(ring);timing.append(countdown);
      }
      host.append(timing);
     }else host.append(element('h2','ВАШ ЗАКАЗ ПРИНЯТ!'),element('p','Ожидайте времени от кухни.'));
    }else if(state.phase==='delivery-completed')host.append(element('h2','ЗАКАЗ ВЫПОЛНЕН.'));
    else if(state.phase==='rejected')host.append(element('h2','ВАШ ЗАКАЗ НЕ ПРИНЯТ.'),element('p','К сожалению, сейчас мы не можем выполнить Ваш заказ. Приносим свои извинения.'));
    else host.append(element('h2','ВАШ ЗАКАЗ ОТПРАВЛЕН!'),element('p','Спасибо, что выбрали MissMaki!'),element('h3','ОЖИДАЙТЕ ПОДТВЕРЖДЕНИЯ ЗАКАЗА.'),element('p','Не закрывайте и не обновляйте страницу, не блокируйте экран телефона. Подтверждение заказа и время готовности появятся здесь автоматически.'));
    if(state.pickup&&['accepted','pickup-ready'].includes(state.phase)){
     const address=element('address');address.append(element('strong','Самовывоз'),element('p','п. Южный, ул. Северная, 16/1'),element('p','Отдел MissMaki'),element('p','Находимся прямо на въезде на парковку.'));host.append(address);
    }
    if(['accepted','pickup-ready'].includes(state.phase))host.append(element('p','Оплата при получении','mm-confirmation-payment'));
   }
   const count=host.querySelector('.mm-confirmation-minutes'),ring=host.querySelector('.ring-progress');
   if(count&&count.textContent!==String(state.minutes)){count.textContent=state.minutes;count.setAttribute('aria-label','Осталось минут: '+state.minutes);}
   if(ring){ring.style.strokeDashoffset=String(1-(state.fraction??0));ring.style.visibility=state.fraction===null?'hidden':'visible';}
  }
  return Object.freeze({update(data){order=data;draw();if(!timer)timer=setInterval(draw,1000);},tick:draw,destroy(){clearInterval(timer);timer=null;order=null;host.replaceChildren();}});
 }
 window.MMOrderConfirmation=Object.freeze({create});
})();
