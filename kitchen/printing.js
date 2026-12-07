/* Printing is isolated from acceptance/alarm. A sent TCP buffer is NOT a printed receipt. */
(()=>{
 if(window.top!==window.self){document.documentElement.hidden=true;return;}
 'use strict';
 const T=window.MMThermal,labels={queued:'Ожидает печати',claimed:'Передаётся — не повторять',sent:'Передано принтеру · печать не подтверждена',unknown:'Результат неизвестен — проверьте принтер',cancelled:'Печать отменена'};
 let features={},enabled=false,active=false,busy=false,overview={gifts:[],jobs:[]},version=0,refreshing=false,nextCapabilityCheck=0,capability=null,epoch=0;
 const native=()=>window.MissMakiPrinter&&typeof MissMakiPrinter.send==='function';
 function device(){if(native())return MissMakiPrinter.deviceId();let id=sessionStorage.getItem('mm-print-device');if(!id){id=MMCompat.uuid();sessionStorage.setItem('mm-print-device',id);}return id;}
 const text=(tag,s)=>{const n=document.createElement(tag);n.textContent=s;return n;};
 function decodePhoto(g){const c=document.createElement('canvas');c.width=g.width;c.height=g.height;const x=c.getContext('2d'),d=x.createImageData(g.width,g.height),b=T.decode(g.raster);for(let y=0;y<g.height;y++)for(let z=0;z<g.width;z++){const i=(y*g.width+z)*4,v=b[y*Math.ceil(g.width/8)+(z>>3)]&(128>>(z&7))?0:255;d.data[i]=d.data[i+1]=d.data[i+2]=v;d.data[i+3]=255;}x.putImageData(d,0,0);return c;}
 function receipt(p){
  const c=document.createElement('canvas');c.width=576;c.height=10000;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.fillStyle='#000';x.textAlign='center';let y=0;
  function line(s,size=26,bold=false){x.font=`${bold?'bold ':''}${size}px sans-serif`;let row='';for(const ch of Array.from(String(s))){if(ch==='\n'||x.measureText(row+ch).width>540){if(y>9600)throw Error('Слишком длинная распечатка');x.fillText(row,288,y+size);y+=size+10;row=ch==='\n'?'':ch;}else row+=ch;}x.fillText(row,288,y+size);y+=size+12;}
  line('MISSMAKI',36,true);
  if(p.kind==='gift'){
   if(p.raster){const photo=decodePhoto(p);x.drawImage(photo,(576-photo.width)/2,y);y+=photo.height+16;}
   if(p.message)line(p.message,28);line('♡',56);line('С любовью, MissMaki',28,true);
   if(p.number!=null)line(`Заказ №${p.number}`,20);
  }else{
   const o=p.order;line(`Заказ №${o.number}`,36,true);if(o.timing==='preorder')line('ПРЕДЗАКАЗ',46,true);line(new Date(o.created_at||Date.now()).toLocaleString('ru-RU'));if(o.timing==='preorder')line((o.requested_date||'').split('-').reverse().join('.')+' к '+(o.requested_time||'').slice(0,5),32,true);line(o.fulfillment==='pickup'?'Самовывоз':'Доставка',30,true);
   if(o.pickup_number)line('Ячейка №'+o.pickup_number,30,true);
   if(o.name)line(o.name);if(o.phone)line(o.phone);if(o.fulfillment==='delivery')line([o.area,o.address].filter(Boolean).join(', '));
   for(const i of o.items)line(`${i.name} × ${i.quantity} · ${i.price} ₽`,26,true);
   if(o.comment)line('Комментарий: '+o.comment);line('Доставка: '+o.delivery+' ₽');line('ИТОГО: '+o.total+' ₽',34,true);if(o.payment)line(o.payment);if(p.kind==='receipt')line('Информационная распечатка. Не фискальный чек.',20);
  }
  const height=Math.ceil(y+24),pixels=x.getImageData(0,0,576,height).data;let top=0;outer:for(;top<height;top++)for(let col=0;col<576;col++)if(pixels[(top*576+col)*4]<128)break outer;
  if(top===height)top=0;const out=document.createElement('canvas');out.width=576;out.height=height-top;out.getContext('2d').drawImage(c,0,-top);return out;
 }
 function bytes(c,{feedLines=3}={}){if(!Number.isInteger(feedLines)||feedLines<0||feedLines>3)throw Error('Проверьте подачу бумаги');const chunks=[new Uint8Array([27,64,27,97,1])];let len=5;for(let y=0;y<c.height;y+=1536){const h=Math.min(1536,c.height-y),d=c.getContext('2d').getImageData(0,y,576,h);const part=T.raster(T.dither(d.data,576,h),576,h);chunks.push(part);len+=part.length;}const end=new Uint8Array(feedLines+4);end.fill(10,0,feedLines);end.set([29,86,66,0],feedLines);chunks.push(end);len+=end.length;const out=new Uint8Array(len);let i=0;for(const b of chunks){out.set(b,i);i+=b.length;}return out;}
 let acknowledgements=[];try{acknowledgements=JSON.parse(localStorage.getItem('mm-print-acks')||'[]');if(!Array.isArray(acknowledgements))acknowledgements=[];}catch(e){}
 function remember(name,args){acknowledgements=acknowledgements.filter(a=>a.args.p_job!==args.p_job);acknowledgements.push({name,args});try{localStorage.setItem('mm-print-acks',JSON.stringify(acknowledgements));}catch(e){}}
 async function flushAcks(){for(const a of [...acknowledgements]){try{await MM.rpc(a.name,a.args);acknowledgements=acknowledgements.filter(x=>x!==a);try{localStorage.setItem('mm-print-acks',JSON.stringify(acknowledgements));}catch(e){}}catch(e){break;}}}
 async function finish(j,status){remember('print_result',{p_job:j.id,p_claim:j.claim,p_status:status});try{await flushAcks();}finally{busy=false;}}
 async function pump(){if(!enabled||!active||busy||!native()||document.hidden)return;busy=true;let j;try{await flushAcks();if(features.safeDefer&&typeof MissMakiPrinter.hasAttempt==='function'){const stranded=await MM.rpc('print_outstanding',{p_device:device()});for(const old of stranded)if(!MissMakiPrinter.hasAttempt(old.id))await MM.rpc('print_defer',{p_job:old.id,p_claim:old.claim});}j=await MM.rpc('print_claim',{p_device:device(),p_job:null,p_manual:false});if(!j){busy=false;return;}const data=bytes(receipt(j.payload),{feedLines:j.payload.kind==='gift'?0:3});pending.set(j.id,j);MissMakiPrinter.send(j.id,j.claim,T.base64(data));}catch(e){if(j)await finish(j,'unknown').catch(()=>{});else busy=false;}}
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
   const status=text('p',jobs.map(j=>`${j.kind==='gift'?'Подарок':j.kind==='receipt'?'Заказ':'Предзаказ'}: ${labels[j.status]}`).join('\n'));status.style.whiteSpace='pre-line';status.setAttribute('role','status');box.append(status);
   const action=(title,fn)=>{const b=text('button',title);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){status.textContent=MMCompat.message(e);}finally{b.disabled=false;}};box.append(b);};
   if(gift&&!gift.deleted)action('Предпросмотр подарка',async()=>{const p=await MM.rpc('gift_preview',{p_order:o.id});const c=receipt({...p,kind:'gift'});c.style.cssText='display:block;max-width:100%;height:auto;margin:10px auto';box.querySelector('canvas')?.remove();box.append(c);});
   if(o.status==='accepted')for(const kind of ['preorder','gift']){
    if(kind==='preorder'&&o.timing!=='preorder'||kind==='gift'&&(!gift||gift.deleted))continue;
    const queued=jobs.find(j=>j.kind===kind&&j.status==='queued'),inFlight=jobs.some(j=>j.kind===kind&&j.status==='claimed');
    if(queued&&!native())action('Передать '+(kind==='gift'?'подарок':'предзаказ')+' в RawBT',async()=>{
     const j=await MM.rpc('print_claim',{p_device:device(),p_job:queued.id,p_manual:true});if(!j)throw Error('Задание уже забрал другой планшет');const data=bytes(receipt(j.payload),{feedLines:j.payload.kind==='gift'?0:3});
     const a=text('a','Нажмите здесь для отправки в RawBT');a.href='intent:base64,'+T.base64(data)+'#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;';a.onclick=()=>{a.remove();finish(j,'unknown').catch(()=>{});};box.append(a);status.textContent='Ожидается нажатие ссылки. RawBT не подтверждает физическую печать.';
    });
    if(!queued&&!inFlight)action(kind==='gift'?'Повторить печать подарка':'Повторить печать предзаказа',async()=>{if(!confirm('Проверьте принтер: предыдущее задание могло напечататься. Создать повторную печать?'))return;await MM.rpc('print_retry',{p_order:o.id,p_kind:kind});status.textContent='Повторное задание создано. Обновите список.';});
   }
   if(o.status==='accepted'&&features.manualOrder){let request=null;action('🖨 Распечатать заказ',async()=>{request??=MMCompat.uuid();await MM.rpc('print_order',{p_order:o.id,p_request:request});request=null;status.textContent='Информационная распечатка добавлена в очередь. Не фискальный чек.';});}
   card.append(box);
  },receipt,bytes,
 };
 setInterval(()=>pump().catch(()=>{}),5000);
})();
