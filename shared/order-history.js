/* Browser-only receipt copies. No auth, contacts, automatic checkout or kiosk history. */
(()=>{
 'use strict';
 if(window.top!==window.self||!['/','/index.html'].includes(location.pathname)||window.MMOrderHistory)return;
 const key='mm-order-history-v1:',footer=document.getElementById('missmaki-footer');if(!footer)return;
 const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const money=n=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:0}).format(n);
 function menu(){const out=new Map();for(const [local,sku] of Object.entries(ORDER_SKUS)){
  const [id,v]=local.split(':'),p=products.find(x=>x.id===Number(id));if(!p)continue;
  const opt=v==='x'?null:p.opts?.[Number(v)];if(v!=='x'&&!opt)continue;
  out.set(sku,{id:p.id,local,option:v,sku,name:p.name,variant:opt?.[0]||'',price:opt?opt[1]:p.price});
 }return out;}
 const amount=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=10000000;
 function clean(r){
  if(!r||!Number.isSafeInteger(r.number)||r.number<1||!Number.isFinite(Date.parse(r.createdAt))||!['delivery','pickup'].includes(r.fulfillment)||!['asap','preorder'].includes(r.timing)||!amount(r.delivery)||!amount(r.total)||!Array.isArray(r.items))return null;
  const items=r.items.filter(x=>x&&typeof x.sku==='string'&&x.sku.length<100&&typeof x.name==='string'&&x.name.length<=150&&typeof x.variant==='string'&&x.variant.length<=100&&amount(x.price)&&Number.isInteger(x.quantity)&&x.quantity>0&&x.quantity<=99).map(x=>({sku:x.sku,name:x.name,variant:x.variant,price:x.price,quantity:x.quantity}));
  if(!items.length||items.length!==r.items.length)return null;
  return {number:r.number,createdAt:r.createdAt,fulfillment:r.fulfillment,timing:r.timing,requestedDate:/^\d{4}-\d{2}-\d{2}$/.test(r.requestedDate||'')?r.requestedDate:'',requestedTime:/^\d{2}:\d{2}$/.test(r.requestedTime||'')?r.requestedTime:'',items,delivery:r.delivery,total:r.total};
 }
 function keys(){return Array.from({length:localStorage.length},(_,i)=>localStorage.key(i)).filter(k=>k?.startsWith(key));}
 function read(){return keys().map(k=>{try{return clean(JSON.parse(localStorage.getItem(k)));}catch(e){return null;}}).filter(Boolean).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));}
 const style=el('style');style.textContent=`
 #mm-history-open{font:inherit;font-size:14px;display:inline-flex;align-items:center;gap:7px;padding:10px 14px;border:1px solid #ddd;border-radius:12px;background:#fff;color:#333;margin:12px 0;cursor:pointer}
 #mm-history-dialog{position:fixed;inset:0;box-sizing:border-box;width:calc(100% - 24px);max-width:740px;max-height:85vh;max-height:85dvh;margin:auto;padding:20px;border:1px solid #ddd;border-radius:18px;background:#fff;color:#222;overflow:auto;z-index:30;font:16px/1.5 -apple-system,BlinkMacSystemFont,Arial,sans-serif;overflow-wrap:anywhere}
 #mm-history-dialog[hidden]{display:none}#mm-history-dialog::backdrop{background:#0007}
 #mm-history-dialog h2{margin:0;font-size:23px}#mm-history-dialog h3{margin:0 0 7px;font-size:18px}
 #mm-history-dialog .history-toolbar{display:flex;justify-content:space-between;align-items:center;gap:12px}
 #mm-history-dialog button{font:inherit;padding:10px 14px;min-height:44px;border:1px solid #ccc;border-radius:10px;background:#fff;color:#222;cursor:pointer}
 #mm-history-dialog .history-receipt{padding:16px 0;border-top:1px solid #ddd}#mm-history-dialog ul{padding-left:22px;margin:10px 0}#mm-history-dialog p{margin:8px 0}
 #mm-history-dialog .history-note{font-size:14px;color:#555}#mm-history-notice{margin:8px 0;font-size:14px;line-height:1.5}
 `;document.head.append(style);
 const opener=el('button');opener.id='mm-history-open';opener.type='button';opener.innerHTML='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 11a9 9 0 1 1 2.5 7M3 4v7h7M12 7v5l3 2"/></svg><span>История заказов</span>';
 const notice=el('p');notice.id='mm-history-notice';notice.setAttribute('role','status');footer.append(opener,notice);
 const dialog=el('dialog');dialog.id='mm-history-dialog';dialog.hidden=true;dialog.setAttribute('aria-labelledby','mm-history-title');
 const toolbar=el('div');toolbar.className='history-toolbar';const title=el('h2','История заказов');title.id='mm-history-title';const close=el('button','Закрыть');close.type='button';toolbar.append(title,close);
 const note=el('p','История сохраняется только в текущем браузере на этом устройстве и может исчезнуть при очистке его данных. Контакты и адрес доставки сюда не сохраняются.');note.className='history-note';
 const feedback=el('p');feedback.setAttribute('role','status');const list=el('div'),clear=el('button','Очистить историю');clear.type='button';dialog.append(toolbar,note,feedback,list,clear);document.body.append(dialog);
 function hide(){if(typeof dialog.close==='function'&&dialog.open)dialog.close();else dialog.removeAttribute('open');dialog.hidden=true;opener.focus({preventScroll:true});}
 close.onclick=hide;dialog.addEventListener('cancel',e=>{e.preventDefault();hide();});
 dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();hide();}if(e.key==='Tab'){const nodes=[...dialog.querySelectorAll('button:not([disabled])')];if(e.shiftKey&&document.activeElement===nodes[0]){e.preventDefault();nodes[nodes.length-1]?.focus();}else if(!e.shiftKey&&document.activeElement===nodes[nodes.length-1]){e.preventDefault();nodes[0]?.focus();}}});
 function repeat(r){
  let pending;try{pending=localStorage.getItem('mm-pending-submission');}catch(e){feedback.textContent='Не удалось проверить предыдущую отправку. Повторите после восстановления доступа к хранилищу.';return;}
  if(busy||document.documentElement.dataset.mmOrderWaiting==='true'||pending){feedback.textContent='Сначала дождитесь результата предыдущей отправки заказа. Корзина не изменена.';return;}
  const current=menu(),warnings=[];let added=0;
  for(const item of r.items){
   const p=current.get(item.sku);
   if(!p||p.name!==item.name||p.variant!==item.variant){warnings.push(item.sku==='gift:birthday'?'Подарочный ролл не переносится автоматически: проверьте актуальные условия акции.':'Недоступно: '+item.name+(item.variant?' — '+item.variant:''));continue;}
   const quantity=Math.min(item.quantity,Math.max(0,99-(cart[p.local]?.quantity||0)));
   if(quantity<item.quantity)warnings.push('Количество ограничено до 99: '+p.name);
   if(!quantity)continue;
   if(p.option!=='x')selected[p.id]=Number(p.option);
   add(p.id);if(quantity>1)change(p.local,quantity-1);added+=quantity;
  }
  if(!added){feedback.textContent=warnings.join(' ')||'Нет доступных позиций для повтора.';return;}
  render();hide();notice.textContent='Позиции добавлены в корзину по актуальным ценам. Заказ не отправлен. Способ получения, дату и время выберите перед отправкой.'+(warnings.length?' '+warnings.join(' '):'');
  document.getElementById('order')?.scrollIntoView({behavior:'smooth',block:'start'});
 }
 function draw(){
  list.replaceChildren();let rows;try{rows=read();}catch(e){feedback.textContent='История недоступна: браузер запретил хранилище или сохранённые данные повреждены.';clear.disabled=false;return;}
  clear.disabled=!keys().length;if(!rows.length){list.append(el('p','В истории пока нет заказов.'));return;}
  for(const r of rows){const card=el('article');card.className='history-receipt';card.append(el('h3','Заказ №'+r.number),el('p',new Date(r.createdAt).toLocaleString('ru-RU')));
   card.append(el('p',(r.timing==='preorder'?'Предзаказ · ':'')+(r.fulfillment==='pickup'?'Самовывоз':'Доставка')));
   if(r.timing==='preorder')card.append(el('p','Получение: '+r.requestedDate.split('-').reverse().join('.')+' '+r.requestedTime));
   const ul=el('ul');for(const item of r.items)ul.append(el('li',item.name+(item.variant?' — '+item.variant:'')+' × '+item.quantity+' · '+money(item.price)+' = '+money(item.price*item.quantity)));card.append(ul,el('p','Доставка: '+money(r.delivery)),el('strong','Итого при оформлении: '+money(r.total)));
   const action=el('p'),button=el('button','Повторить заказ');button.type='button';button.onclick=()=>repeat(r);action.append(button);card.append(action);list.append(card);
  }
 }
 opener.onclick=()=>{feedback.textContent='';draw();dialog.hidden=false;if(!dialog.open){if(typeof dialog.showModal==='function')dialog.showModal();else{dialog.setAttribute('open','');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');}}close.focus();};
 clear.onclick=()=>{if(!window.confirm('Очистить историю заказов в этом браузере? Это не отменит заказы, уже отправленные на кухню.'))return;try{keys().forEach(k=>localStorage.removeItem(k));feedback.textContent='История очищена.';draw();}catch(e){feedback.textContent='Не удалось очистить историю. Проверьте доступ к хранилищу браузера.';}};
 window.addEventListener('storage',e=>{if((e.key===null||e.key.startsWith(key))&&dialog.open)draw();});
 window.MMOrderHistory={record(data){
  try{const current=menu(),items=data.items.map(x=>{const p=current.get(x.sku);return p?{sku:p.sku,name:p.name,variant:p.variant,price:x.price,quantity:x.quantity}:null;});
   if(items.some(x=>!x))throw Error('unknown SKU');
   if(data.birthdayGift)items.push({sku:'gift:birthday',name:'Подарочный ролл ко дню рождения',variant:'',price:0,quantity:1});
   const record=clean({...data,items});if(!record)throw Error('invalid receipt');
   const rowKey=key+record.number;let existing;try{existing=clean(JSON.parse(localStorage.getItem(rowKey)));}catch(e){}if(existing)return;
   localStorage.setItem(rowKey,JSON.stringify(record));if(dialog.open)draw();
  }catch(e){notice.textContent='Заказ отправлен, но сохранить его в истории не удалось. Проверьте доступ к хранилищу и свободное место браузера.';}
 }};
})();
