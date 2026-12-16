/* Explicit extras review. Uses the existing cart, catalog and idempotent submission. */
(() => {
 'use strict';
 let dialog, backdrop, resolveReview, decision, savedOverflow, previousFocus;
 const rows = new Map();
 // Approved photographs are scoped to this dialog; never mutate the menu catalog.
 const popupPhotos=Object.freeze({"34:x":"./assets/extras-popup/chopsticks-4d52769f62c6.webp","36:x":"./assets/extras-popup/wasabi-d6171c6ae4c2.webp","35:x":"./assets/extras-popup/ginger-d5d81dd4ec96.webp","33:3":"./assets/extras-popup/unagi-2993ece4de49.webp","33:2":"./assets/extras-popup/caesar-31d26505c063.webp","33:0":"./assets/extras-popup/spicy-09c111bcef6b.webp","33:1":"./assets/extras-popup/soy-6add36aaf1a3.webp"});
 const catalog = () => extraOptions();
 const missing = items => catalog().filter(x => x.basic && !(items ? items.some(item => item.sku===ORDER_SKUS[x.key] && item.quantity>0) : cart[x.key]?.quantity>0));
 const metadata = (shown,items) => ({version:1,shown,confirmed:shown,missing:missing(items).map(x => ({sku:ORDER_SKUS[x.key],name:x.label}))});
 const note = data => data.shown ? 'Дополнения подтверждены. '+(data.missing.length ? 'Не добавлены: '+data.missing.map(x => x.name).join(', ')+'.' : 'Все основные дополнения добавлены.') : '';
 const canonical = x => JSON.stringify(x,(_k,v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k,v[k]])) : v);
 function draft(){try{return JSON.parse(localStorage.getItem('mm-pending-submission'))?.payload;}catch{return null;}}
 function element(tag,text,className){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n;}
 function finish(confirmed,acknowledged=confirmed){
  if(!resolveReview)return;
  if(confirmed && !Object.keys(cart).length)return;
  decision=acknowledged && Object.keys(cart).length ? {data:metadata(true)} : null;
  const done=resolveReview;resolveReview=null;
  if(dialog.hasAttribute('open') && typeof dialog.close==='function')dialog.close();
  else dialog.removeAttribute('open');
  if(backdrop)backdrop.hidden=true;
  document.body.style.overflow=savedOverflow;
  previousFocus?.focus({preventScroll:true});
  done(confirmed);
 }
 function ensureDialog(){
  if(dialog)return;
  dialog=element('dialog');dialog.id='mm-extras-dialog';dialog.setAttribute('aria-labelledby','mm-extras-title');dialog.setAttribute('aria-describedby','mm-extras-description');
  dialog.innerHTML='<div class="extras-heading"><h2 id="mm-extras-title" tabindex="-1">Не забыли дополнения?</h2><p id="mm-extras-description" class="extras-description">Соусы, имбирь, васаби и палочки приобретаются отдельно и не входят в стоимость роллов и сетов</p></div><div id="mm-extras-list"></div><div class="extras-footer"><p class="extras-total" aria-live="polite"></p><p id="mm-extras-missing" aria-live="polite"></p><div class="extras-actions"><button id="mm-extras-back" type="button">Вернуться к заказу</button><button id="mm-extras-confirm" type="button"></button></div></div>';
  document.body.append(dialog);
  dialog.querySelector('#mm-extras-back').onclick=()=>finish(false,true);
  dialog.querySelector('#mm-extras-confirm').onclick=()=>finish(true);
  dialog.addEventListener('cancel',e=>{e.preventDefault();finish(false);});
  // A queued close event from the previous review must not cancel a newly opened one.
  dialog.addEventListener('close',()=>{if(!dialog.hasAttribute('open'))finish(false);});
  dialog.addEventListener('click',e=>{const r=dialog.getBoundingClientRect();if(e.target===dialog && (e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))finish(false);});
  dialog.addEventListener('keydown',e=>{
   if(!dialog.classList.contains('extras-fallback'))return;
   if(e.key==='Escape'){e.preventDefault();finish(false);}
   if(e.key==='Tab'){
    const buttons=[...dialog.querySelectorAll('button:not(:disabled)')],first=buttons[0],last=buttons[buttons.length-1];
    if(e.shiftKey && (document.activeElement===first||document.activeElement===dialog.querySelector('h2'))){e.preventDefault();last?.focus();}
    else if(!e.shiftKey && document.activeElement===last){e.preventDefault();first?.focus();}
   }
  });
 }
 function draw(){
  const list=dialog.querySelector('#mm-extras-list');list.replaceChildren();rows.clear();
  for(const entry of catalog()){
   const card=element('article',undefined,'extras-item');card.dataset.extraKey=entry.key;
   const photo=popupPhotos[ORDER_SKUS[entry.key]]||entry.photo;
   if(photo){const img=element('img',undefined,'extras-photo');img.src=photo;img.alt=entry.label;img.loading='lazy';img.decoding='async';img.width=384;img.height=256;card.append(img);}
   const copy=element('div'),name=element('h3',entry.label,'extras-name'),portion=element('p',entry.portion+' — '+fmt(entry.price)+' ₽','extras-portion'),counter=element('div',undefined,'extras-counter');counter.setAttribute('role','group');counter.setAttribute('aria-label','Количество: '+entry.label);
   const minus=element('button','−'),count=element('output','0'),plus=element('button','+');
   for(const [button,delta] of [[minus,-1],[plus,1]]){
    button.type='button';button.dataset.step=delta;button.setAttribute('aria-label',(delta<0?'Уменьшить количество: ':'Увеличить количество: ')+entry.label);
    button.onclick=()=>{
     if(delta<0)change(entry.key,-1);
     else if((cart[entry.key]?.quantity||0)<99){
      const before=selected[entry.p.id];if(entry.i!==null)selected[entry.p.id]=entry.i;
      try{add(entry.p.id);}finally{if(before===undefined)delete selected[entry.p.id];else selected[entry.p.id]=before;}
     }
    };
   }
   count.setAttribute('aria-live','polite');count.setAttribute('aria-label','Количество в корзине');counter.append(minus,count,plus);copy.append(name,portion,counter);card.append(copy);list.append(card);rows.set(entry.key,{minus,count,plus});
  }
  sync();
 }
 function sync(){
  // Editing a non-empty basket belongs to the same order. Only an empty cart
  // or a server-acknowledged submission starts a new review lifecycle.
  if(!Object.keys(cart).length)reset();
  if(!dialog?.hasAttribute('open'))return;
  for(const [key,row] of rows){const qty=cart[key]?.quantity||0;row.count.textContent=qty;row.minus.disabled=qty===0;row.plus.disabled=qty>=99;}
  const absent=missing();dialog.querySelector('.extras-total').textContent='Итого: '+fmt(totals().total)+' ₽';
  dialog.querySelector('#mm-extras-missing').textContent=absent.length?'В заказ не добавлены: '+absent.map(x=>x.label).join(', ')+'.':'Все основные дополнения добавлены.';
  const confirm=dialog.querySelector('#mm-extras-confirm');confirm.textContent=absent.length?'Продолжить без недостающих дополнений':'Подтвердить дополнения и отправить заказ';confirm.disabled=!Object.keys(cart).length;
 }
 async function confirm(){
  if(decision?.data.shown)return true;
  if(!missing().length){decision={data:metadata(false)};return true;}
  ensureDialog();previousFocus=document.activeElement;savedOverflow=document.body.style.overflow;document.body.style.overflow='hidden';
  const result=new Promise(resolve=>{resolveReview=resolve;});
  if(typeof dialog.showModal==='function')dialog.showModal();else{
   if(!backdrop){backdrop=element('div');backdrop.id='mm-extras-backdrop';backdrop.onclick=()=>finish(false);document.body.append(backdrop);}
   backdrop.hidden=false;dialog.classList.add('extras-fallback');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('open','');
  }
  draw();dialog.scrollTop=0;dialog.querySelector('h2').focus({preventScroll:true});return result;
 }
 function decorate(content){
  if(!decision || (!decision.data.shown && missing(content.items).length))throw Error('Подтвердите выбранные дополнения перед отправкой заказа.');
  // An older lost-response draft must keep its exact payload and request ID.
  // Adding a field to that retry would change its existing fingerprint.
  const old=draft();if(old && !old.extrasConfirmation && canonical(content)===canonical(old))return;
  // Save the items actually submitted, including changes made after reviewing.
  content.extrasConfirmation=metadata(decision.data.shown,content.items);
  const summary=note(content.extrasConfirmation);if(summary)content.comment=[content.comment,summary].filter(Boolean).join('\n');
 }
 function reset(){decision=null;}
 // Restore only this cart's acknowledged review, keeping lost-response retries identical.
 const old=draft(),data=old?.extrasConfirmation;
 if(data?.version===1 && Array.isArray(data.missing) && typeof data.shown==='boolean' && data.confirmed===data.shown){
  const expected=metadata(data.shown),items=Object.values(cart).map(x=>[ORDER_SKUS[x.sku],x.quantity,x.price]).sort(),saved=(old.items||[]).map(x=>[x.sku,x.quantity,x.price]).sort();
  if(canonical(data)===canonical(expected) && canonical(items)===canonical(saved)){
   const field=document.getElementById('comment'),summary=note(data);
   if(summary && field.value===summary)field.value='';else if(summary && field.value.endsWith('\n'+summary))field.value=field.value.slice(0,-summary.length-1);
   decision={data};
  }
 }
 document.addEventListener('mm-cart-updated',sync);
 window.MMExtras=Object.freeze({confirm,decorate,reset});
})();
