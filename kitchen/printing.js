/* One presentation model for the staff card and its 80 mm kitchen ticket.
   This only formats a copy: original order data and checkout policies stay intact. */
(function(root,factory){const model=factory();if(typeof module==='object'&&module.exports)module.exports=model;else root.MMKitchenOrder=model;})(typeof window==='undefined'?globalThis:window,()=>{
 'use strict';
 const birthdayNote='🎂 ПОДАРОЧНЫЙ РОЛЛ 0 ₽ (стоимость 500 ₽). При получении проверить ОРИГИНАЛ документа: день рождения именно сегодня. Без документа получить 500 ₽ за ролл.';
 const name=i=>String(i.name||''),normal=s=>String(s||'').trim().toLocaleLowerCase('ru-RU');
 const gift=i=>/^(?:подарочный ролл(?::|$)|ролл в подарок(?:\s|$))/i.test(name(i));
 function rank(i){
  const sku=String(i.sku||''),id=Number(sku.split(':')[0]),n=normal(name(i));
  if(/^\d+:/.test(sku)){
   if(id>=19&&id<=29)return 0;
   if(id>=1&&id<=18)return id===16?5:1;
   if(id===30)return 2;if(id===31)return 3;if(id===32)return 4;
   if(id===33)return {'1':10,'3':14,'2':15,'0':16}[sku.split(':')[1]]??17;
   if(id===34)return 13;if(id===35)return 11;if(id===36)return 12;
  }
  if(/(?:^|\s)(?:сет|набор)(?:\s|$)/.test(n))return 0;
  if(/гункан/.test(n))return 2;
  if(/^суши(?:\s|$)/.test(n))return 3;
  if(/мидии/.test(n))return 4;
  if(/^соев\S*\s+соус|^соус\s*(?:[—-]\s*)?соев/.test(n))return 10;
  if(/^имбирь(?:\s|$)/.test(n))return 11;if(/^васаби(?:\s|$)/.test(n))return 12;if(/^палочки(?:\s|$)/.test(n))return 13;
  for(const [word,r]of [['унаги',14],['цезарь',15],['спайси',16]])if(new RegExp('^(?:соус\\s*(?:[—-]\\s*)?'+word+'(?:\\s|$)|'+word+'\\s+соус(?:\\s|$))').test(n))return r;
  if(/ролл|хосомаки|^(?:филадельфия|калифорния|канада|сакура|цезарь)(?:\s|$)/.test(n)&&!/^соус/.test(n))return 1;
  return /^соус(?:\s|$)|соус$/.test(n)||i.group==='extras'||i.category==='extras'?17:5;
 }
 function cleanComment(value){return String(value||'').split(/\r?\n/).filter(line=>{
  const s=line.trim();return s!==birthdayNote&&!/^Дополнения подтверждены\. (?:Не добавлены: .+\.|Все основные дополнения добавлены\.)$/.test(s);
 }).join('\n').trim();}
 function itemText(i){const q=Number(i.quantity),amount=Number.isFinite(q)&&q>0?String(q):'—';let unit='шт.';if(rank(i)===13)unit=q%10===1&&q%100!==11?'пара':q%10>=2&&q%10<=4&&(q%100<12||q%100>14)?'пары':'пар';return `● ${name(i)} — ${amount} ${unit}`;}
 function parts(order){
  const rows=(Array.isArray(order.items)?order.items:[]).map((item,index)=>({item,index}));
  const sorted=rows.filter(x=>!gift(x.item)).sort((a,b)=>rank(a.item)-rank(b.item)||a.index-b.index).map(x=>x.item);
  const gifts=rows.filter(x=>gift(x.item)).map(x=>x.item),hasGift=gifts.length||order.birthdayGift===true||order.payload?.birthdayGift===true;
  const count=gifts.length?gifts.reduce((n,i)=>n+(Number(i.quantity)||0),0):1;
  return {main:sorted.filter(i=>rank(i)<10),extras:sorted.filter(i=>rank(i)>=10),gift:hasGift?'● РОЛЛ В ПОДАРОК'+(count!==1?` — ${count} шт.`:''):'',comment:cleanComment(order.comment)};
 }
 function blocks(order){
  const p=parts(order),out=[],add=(role,text)=>out.push({role,text:String(text)}),rule=()=>{if(out[out.length-1]?.role!=='rule')add('rule','');};
  add('order',`ЗАКАЗ № ${order.number??'—'}`);add('cell',`ЯЧЕЙКА № ${order.pickup_number??'—'}`);rule();
  p.main.forEach(i=>add('item',itemText(i)));if(p.gift)add('gift',p.gift);rule();
  p.extras.forEach(i=>add('item',itemText(i)));rule();
  add('fulfillment',order.fulfillment==='pickup'?'САМОВЫВОЗ':'ДОСТАВКА');
  if(order.fulfillment==='delivery'&&(order.address||order.area))add('address','Адрес: '+[order.area,order.address].filter(Boolean).join(', '));
  if((order.phone||'').trim())add('phone','Тел.: '+order.phone);
  if((order.name||'').trim())add('meta',order.name);
  if(order.timing==='preorder'){
   add('preorder','ПРЕДЗАКАЗ');const date=(order.requested_date||'').split('-').reverse().join('.');
   add('schedule',`Дата и время: ${date} к ${(order.requested_time||'').slice(0,5)}`);
  }else if(order.minutes)add('meta',`Ожидание ${order.minutes} минут`);
  const created=new Date(order.created_at);if(order.created_at&&Number.isFinite(created.getTime()))add('meta',created.toLocaleString('ru-RU',{timeZone:'Europe/Moscow'}));
  rule();add('total',`ИТОГО: ${order.total} ₽`);
  if(p.comment){rule();add('comment','КОММЕНТАРИЙ:\n'+p.comment);}
  return out;
 }
 function courierBlocks(order){
  if(order.fulfillment!=='delivery')throw Error('Курьерский чек доступен только для доставки');
  const out=[],add=(role,text)=>out.push({role,text:String(text)}),p=parts(order);
  add('order',`ЗАКАЗ № ${order.number??'—'}`);add('rule','');add('fulfillment','ДОСТАВКА');
  if(order.address||order.area)add('address','Адрес: '+[order.area,order.address].filter(Boolean).join(', '));
  if((order.phone||'').trim())add('phone','Тел.: '+order.phone);
  if(p.comment){add('rule','');add('comment','Комментарий: '+p.comment);}
  if(p.gift)add('document','ОРИГИНАЛ ДОКУМЕНТА!');
  add('rule','');add('total',`ИТОГО: ${order.total} ₽`);return out;
 }
 return Object.freeze({parts,blocks,courierBlocks,itemText,rank,cleanComment});
});
/* Printing is isolated from acceptance/alarm. A sent TCP buffer is NOT a printed receipt. */
(()=>{
 if(typeof window==='undefined')return;
 if(window.top!==window.self){document.documentElement.hidden=true;return;}
 'use strict';
 const T=window.MMThermal,labels={queued:'Ожидает печати',claimed:'Передаётся — не повторять',sent:'Передано принтеру · печать не подтверждена',unknown:'Результат неизвестен — проверьте принтер',cancelled:'Печать отменена'};
 let features={},enabled=false,active=false,busy=false,overview={gifts:[],jobs:[]},version=0,refreshing=false,nextCapabilityCheck=0,capability=null,epoch=0;
 const native=()=>window.MissMakiPrinter&&typeof MissMakiPrinter.send==='function';
 function device(){if(native())return MissMakiPrinter.deviceId();let id=sessionStorage.getItem('mm-print-device');if(!id){id=MMCompat.uuid();sessionStorage.setItem('mm-print-device',id);}return id;}
 const text=(tag,s)=>{const n=document.createElement(tag);n.textContent=s;return n;};
 function decodePhoto(g){const c=document.createElement('canvas');c.width=g.width;c.height=g.height;const x=c.getContext('2d'),d=x.createImageData(g.width,g.height),b=T.decode(g.raster);for(let y=0;y<g.height;y++)for(let z=0;z<g.width;z++){const i=(y*g.width+z)*4,v=b[y*Math.ceil(g.width/8)+(z>>3)]&(128>>(z&7))?0:255;d.data[i]=d.data[i+1]=d.data[i+2]=v;d.data[i+3]=255;}x.putImageData(d,0,0);return c;}
 function receipt(p){
  if(p.kind==='courier')return courierReceipt(p.order);
  if(p.kind!=='gift')return orderReceipt(p.order);
  const c=document.createElement('canvas');c.width=576;c.height=10000;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.fillStyle='#000';x.textAlign='center';let y=0;
  function line(s,size=26,bold=false){x.font=`${bold?'bold ':''}${size}px sans-serif`;let row='';for(const ch of Array.from(String(s))){if(ch==='\n'||x.measureText(row+ch).width>540){if(y>9600)throw Error('Слишком длинная распечатка');x.fillText(row,288,y+size);y+=size+10;row=ch==='\n'?'':ch;}else row+=ch;}x.fillText(row,288,y+size);y+=size+12;}
  line('MISSMAKI',36,true);
  if(p.kind==='gift'){
   if(p.raster){const photo=decodePhoto(p);x.drawImage(photo,(576-photo.width)/2,y);y+=photo.height+16;}
   if(p.message)line(p.message,28);line('♡',56);line('С любовью, MissMaki',28,true);
   if(p.number!=null)line(`Заказ №${p.number}`,20);
  }
  const height=Math.ceil(y+24),pixels=x.getImageData(0,0,576,height).data;let top=0;outer:for(;top<height;top++)for(let col=0;col<576;col++)if(pixels[(top*576+col)*4]<128)break outer;
  if(top===height)top=0;const out=document.createElement('canvas');out.width=576;out.height=height-top;out.getContext('2d').drawImage(c,0,-top);return out;
 }
 function orderReceipt(order){
  const c=document.createElement('canvas');c.width=576;c.height=10000;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,576,10000);x.fillStyle='#000';x.textAlign='left';let y=0;
  const sizes={order:48,cell:46,fulfillment:46,total:44,address:34,phone:34,gift:34,comment:34,preorder:34,schedule:30,meta:24,item:30};
  for(const b of MMKitchenOrder.blocks(order)){
   if(b.role==='rule'){if(y>9600)throw Error('Слишком длинная распечатка');y+=10;x.fillRect(18,y,540,3);y+=17;continue;}
   const size=sizes[b.role]||30;x.font=`${b.role==='meta'?'':'bold '}${size}px sans-serif`;
   const draw=s=>{if(y+size+12>9600)throw Error('Слишком длинная распечатка');x.fillText(s,18,y+size);y+=size+10;};
   // Wrap words, then oversized tokens, without clipping phone/address/comment.
   for(const paragraph of b.text.split('\n')){let row='';for(const token of paragraph.split(/(\s+)/)){if(row&&x.measureText(row+token).width>540){draw(row.trimEnd());row='';}for(const ch of Array.from(token)){if(x.measureText(row+ch).width>540){draw(row.trimEnd());row='';}if(row||ch.trim())row+=ch;}}draw(row.trimEnd());}
  }
  const height=Math.ceil(y+24),pixels=x.getImageData(0,0,576,height).data;let top=0;outer:for(;top<height;top++)for(let col=0;col<576;col++)if(pixels[(top*576+col)*4]<128)break outer;
  const out=document.createElement('canvas');out.width=576;out.height=height-top;out.getContext('2d').drawImage(c,0,-top);out.mmAlignment=0;return out;
 }
 function courierReceipt(order){
  const c=document.createElement('canvas');c.width=576;c.height=6000;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,576,6000);x.fillStyle='#000';x.textAlign='left';let y=0;
  for(const block of MMKitchenOrder.courierBlocks(order)){
   if(block.role==='rule'){y+=5;x.fillRect(18,y,540,2);y+=10;continue;}
   const framed=block.role==='document',size={order:44,fulfillment:38,total:42,document:34}[block.role]||32;
   x.font=`bold ${size}px sans-serif`;const left=framed?28:18,width=framed?520:540,rows=[];
   for(const paragraph of block.text.split('\n')){let row='';for(const token of paragraph.split(/(\s+)/)){if(row&&x.measureText(row+token).width>width){rows.push(row.trimEnd());row='';}for(const ch of Array.from(token)){if(x.measureText(row+ch).width>width){rows.push(row.trimEnd());row='';}if(row||ch.trim())row+=ch;}}if(row)rows.push(row.trimEnd());}
   const top=y;if(framed)y+=10;for(const row of rows){if(y+size+20>5800)throw Error('Слишком длинная распечатка');x.fillText(row,left,y+size);y+=size+5;}
   if(framed){y+=6;x.lineWidth=3;x.strokeRect(18,top+2,540,y-top);y+=8;}
  }
  const height=Math.ceil(y+8),pixels=x.getImageData(0,0,576,height).data;let top=0;outer:for(;top<height;top++)for(let col=0;col<576;col++)if(pixels[(top*576+col)*4]<128)break outer;
  const out=document.createElement('canvas');out.width=576;out.height=height-top;out.getContext('2d').drawImage(c,0,-top);out.mmAlignment=0;return out;
 }
 function bytes(c,{feedLines=3}={}){if(!Number.isInteger(feedLines)||feedLines<0||feedLines>3)throw Error('Проверьте подачу бумаги');const chunks=[new Uint8Array([27,64,27,97,c.mmAlignment===0?0:1])];let len=5;for(let y=0;y<c.height;y+=1536){const h=Math.min(1536,c.height-y),d=c.getContext('2d').getImageData(0,y,576,h);const part=T.raster(T.dither(d.data,576,h),576,h);chunks.push(part);len+=part.length;}const end=new Uint8Array(feedLines+4);end.fill(10,0,feedLines);end.set([29,86,66,0],feedLines);chunks.push(end);len+=end.length;const out=new Uint8Array(len);let i=0;for(const b of chunks){out.set(b,i);i+=b.length;}return out;}
 let acknowledgements=[];try{acknowledgements=JSON.parse(localStorage.getItem('mm-print-acks')||'[]');if(!Array.isArray(acknowledgements))acknowledgements=[];}catch(e){}
 function remember(name,args){acknowledgements=acknowledgements.filter(a=>a.args.p_job!==args.p_job);acknowledgements.push({name,args});try{localStorage.setItem('mm-print-acks',JSON.stringify(acknowledgements));}catch(e){}}
 async function flushAcks(){for(const a of [...acknowledgements]){try{await MM.rpc(a.name,a.args);acknowledgements=acknowledgements.filter(x=>x!==a);try{localStorage.setItem('mm-print-acks',JSON.stringify(acknowledgements));}catch(e){}}catch(e){break;}}}
 async function finish(j,status){remember('print_result',{p_job:j.id,p_claim:j.claim,p_status:status});try{await flushAcks();}finally{busy=false;}}
 async function pump(){if(!enabled||!active||busy||!native()||document.hidden)return;busy=true;let j;try{await flushAcks();if(features.safeDefer&&typeof MissMakiPrinter.hasAttempt==='function'){const stranded=await MM.rpc('print_outstanding',{p_device:device()});for(const old of stranded)if(!MissMakiPrinter.hasAttempt(old.id))await MM.rpc('print_defer',{p_job:old.id,p_claim:old.claim});}j=await MM.rpc(features.courier?'print_claim_v2':'print_claim',{p_device:device(),p_job:null,p_manual:false});if(!j){busy=false;return;}const data=bytes(receipt(j.payload),{feedLines:j.payload.kind==='gift'?0:j.payload.kind==='courier'?1:3});pending.set(j.id,j);MissMakiPrinter.send(j.id,j.claim,T.base64(data));}catch(e){if(j)await finish(j,'unknown').catch(()=>{});else busy=false;}}
 const pending=new Map();
 window.MMPrinting={get version(){return version;},stop(){epoch++;active=false;overview={gifts:[],jobs:[]};version++;},async refresh(orders){
   if(refreshing)return;refreshing=true;const generation=epoch;
   try{if(Date.now()>=nextCapabilityCheck){try{features=(await MM.rpc('print_features'))||{};}catch(e){features={};}nextCapabilityCheck=Date.now()+60000;capability=await MM.rpc('gift_capabilities');}const cap=capability;if(generation!==epoch||cap?.version!==11)return;enabled=(cap.printingEnabled??cap.enabled)===true;active=true;const data={gifts:[],jobs:[]};for(let i=0;i<orders.length;i+=500){const part=await MM.rpc('print_overview',{p_orders:orders.slice(i,i+500).map(o=>o.id)});data.gifts.push(...part.gifts);data.jobs.push(...part.jobs);}if(generation!==epoch)return;if(JSON.stringify(data)!==JSON.stringify(overview)){overview=data;version++;}
    if(native()&&!document.getElementById('print-setup')){const b=text('button','Настроить автоматическую печать');b.id='print-setup';b.onclick=async()=>{if(!confirm('Подтверждаю готовность этого планшета, качество печати реальной фотографии с автокоррекцией и включение подарков. Назначить этот планшет основным?'))return;try{if(features.manualOrder)await MM.rpc('print_approve_photo');await MM.rpc('print_setup',{p_device:device(),p_enabled:true});enabled=true;capability={version:11,enabled:true};b.textContent='Автопечать включена на этом планшете';}catch(e){alert(MMCompat.message(e));}};document.querySelector('.tools').append(b);}await pump();
   }catch(e){/* An unavailable printing feature must never break kitchen reception. */}finally{refreshing=false;}
  },async nativeResult(id,claim,ok,retryable=false){const j=pending.get(id);if(!j||j.claim!==claim)return;pending.delete(id);if(!ok&&retryable&&features.safeDefer){remember('print_defer',{p_job:id,p_claim:claim});try{await flushAcks();}finally{busy=false;}}else await finish(j,ok===true?'sent':'unknown').catch(()=>{});},
  decorate(o,card){
   if(!active)return;const gift=overview.gifts.find(g=>g.order_id===o.id),jobs=overview.jobs.filter(j=>j.order_id===o.id);
   if(!gift&&!jobs.length&&!(o.status==='accepted'&&(features.manualOrder||o.timing==='preorder'&&enabled)))return;
   const box=document.createElement('section');box.className='print-info';box.style.cssText='border-top:1px solid #ddd;margin-top:12px;padding-top:12px';
   if(gift){
    const badge=document.createElement('div');badge.className='gift-order-badge';badge.style.cssText='background:#DDF3D8;color:#000;border-radius:12px;padding:12px;margin-bottom:10px;font-size:18px;line-height:1.4';
    badge.append(text('strong','📸 К заказу добавлен подарок!'),text('div',[gift.photo?'фотография':'',gift.message?'послание':''].filter(Boolean).join(' + ')));
    if(gift.deleted)badge.append(text('div','Фото и послание удалены · повторная печать недоступна'));
    box.append(badge);
   }
   const status=text('p',jobs.map(j=>`${j.kind==='gift'?'Подарок':j.kind==='receipt'?'Заказ':j.kind==='courier'?'Курьеру':'Предзаказ'}: ${labels[j.status]}`).join('\n'));status.style.whiteSpace='pre-line';status.setAttribute('role','status');box.append(status);
   const action=(title,fn)=>{const b=text('button',title);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){status.textContent=MMCompat.message(e);}finally{b.disabled=false;}};box.append(b);return b;};
   if(gift&&!gift.deleted)action('Предпросмотр подарка',async()=>{const p=await MM.rpc('gift_preview',{p_order:o.id});const c=receipt({...p,kind:'gift'});c.style.cssText='display:block;max-width:100%;height:auto;margin:10px auto';box.querySelector('canvas')?.remove();box.append(c);});
   if(o.status==='accepted')for(const kind of ['preorder','gift']){
    if(kind==='preorder'&&o.timing!=='preorder'||kind==='gift'&&(!gift||gift.deleted))continue;
    const queued=jobs.find(j=>j.kind===kind&&j.status==='queued'),inFlight=jobs.some(j=>j.kind===kind&&j.status==='claimed');
    if(queued&&!native())action('Передать '+(kind==='gift'?'подарок':'предзаказ')+' в RawBT',async()=>{
     const j=await MM.rpc(features.courier?'print_claim_v2':'print_claim',{p_device:device(),p_job:queued.id,p_manual:true});if(!j)throw Error('Задание уже забрал другой планшет');const data=bytes(receipt(j.payload),{feedLines:j.payload.kind==='gift'?0:j.payload.kind==='courier'?1:3});
     const a=text('a','Нажмите здесь для отправки в RawBT');a.href='intent:base64,'+T.base64(data)+'#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;';a.onclick=()=>{a.remove();finish(j,'unknown').catch(()=>{});};box.append(a);status.textContent='Ожидается нажатие ссылки. RawBT не подтверждает физическую печать.';
    });
    if(!queued&&!inFlight)action(kind==='gift'?'Повторить печать подарка':'Повторить печать предзаказа',async()=>{if(!confirm('Проверьте принтер: предыдущее задание могло напечататься. Создать повторную печать?'))return;await MM.rpc('print_retry',{p_order:o.id,p_kind:kind});status.textContent='Повторное задание создано. Обновите список.';});
   }
   if(o.status==='accepted'&&features.manualOrder){let request=null;const main=action('🖨 Распечатать заказ',async()=>{request??=MMCompat.uuid();await MM.rpc('print_order',{p_order:o.id,p_request:request});request=null;status.textContent='Информационная распечатка добавлена в очередь. Не фискальный чек.';});
    if(o.fulfillment==='delivery'&&features.courier){const row=document.createElement('div');row.className='print-manual-actions';row.append(main,courierButton(o,status));box.append(row);}
   }
   card.append(box);
  },receipt,bytes,
 };
 const courierRequests=new Map();
 function courierButton(order,status){
  const key='mm-courier-intent:'+order.id;let state=courierRequests.get(order.id);
  if(!state){state={request:null,until:0,sending:false};try{const saved=JSON.parse(sessionStorage.getItem(key));if(saved&&/^[a-f0-9-]{36}$/.test(saved.request||''))state.request=saved.request;if(Number.isFinite(saved?.until)&&saved.until<Date.now()+60000)state.until=saved.until;}catch(e){}courierRequests.set(order.id,state);}
  const save=()=>{try{sessionStorage.setItem(key,JSON.stringify({request:state.request,until:state.until}));}catch(e){}};
  const b=document.createElement('button');b.type='button';b.className='courier-print';b.setAttribute('aria-label','Курьеру');
  b.innerHTML='<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 10l2-5h12l2 5M3 10h18v8H3zM6 18v2m12-2v2M6 13h2m8 0h2"/></svg><span>Курьеру</span>';
  const update=()=>{b.disabled=state.sending||Date.now()<state.until;if(!b.disabled&&!state.request){try{sessionStorage.removeItem(key);}catch(e){}}if(!state.sending&&b.disabled)setTimeout(update,Math.max(1,state.until-Date.now()));};
  b.onclick=async()=>{if(state.sending||Date.now()<state.until)return;state.sending=true;state.request??=MMCompat.uuid();save();update();try{const job=await MM.rpc('print_courier',{p_order:order.id,p_request:state.request});if(!/^[a-f0-9-]{36}$/.test(job||''))throw Error('Сервер не подтвердил печать. Повторите нажатие: сохранён прежний номер запроса.');state.request=null;state.until=Date.now()+5000;status.textContent='Курьерский чек добавлен в очередь печати.';await pump();}catch(e){state.until=Date.now()+1000;status.textContent=MMCompat.message(e);}finally{state.sending=false;save();update();}};
  update();return b;
 }
 setInterval(()=>pump().catch(()=>{}),5000);
})();
