/* Local-only photo quality test. No MM/API/auth/storage calls. */
(()=>{'use strict';
 const $=id=>document.getElementById(id),T=MMThermal,MAX_FILE=12*1024*1024,MAX_PIXELS=40000000;
 let source=null,photo=null,printing=false,loading=false,generation=0,receipt=null,current=null,unknown=false,cachedSource=null,cachedMode=null;
 const load=name=>new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=new URL('vendor/'+name,document.baseURI);s.onload=resolve;s.onerror=()=>reject(Error('Не удалось открыть этот формат. Попробуйте JPG или PNG'));document.head.append(s);});
 function bounded(promise,ms){return new Promise((resolve,reject)=>{let done=false;const timer=setTimeout(()=>{done=true;reject(Error('Фото обрабатывается слишком долго. Попробуйте JPG или PNG'));},ms);Promise.resolve(promise).then(value=>{if(done){value?.close?.();return;}done=true;clearTimeout(timer);resolve(value);},e=>{if(done)return;done=true;clearTimeout(timer);reject(e);});});}
 async function image(file){
  if(file.size>MAX_FILE)throw Error('Файл слишком большой. Выберите фото до 12 МБ');
  const head=new Uint8Array(await file.slice(0,32).arrayBuffer());
  const ascii=String.fromCharCode(...head),type=ascii.slice(0,4)==='RIFF'&&ascii.slice(8,12)==='WEBP'?'webp':head[0]===255&&head[1]===216?'jpeg':head[0]===137&&ascii.slice(1,4)==='PNG'?'png':ascii.startsWith('GIF8')?'gif':ascii.startsWith('BM')?'bmp':ascii.startsWith('II*\0')||ascii.startsWith('MM\0*')?'tiff':ascii.slice(4,8)==='ftyp'&&/hei[cf]|mif1|msf1|avif/.test(ascii)?'heif':null;
  if(!type)throw Error('Это не поддерживаемая фотография. Выберите JPG, PNG, HEIC, WEBP, BMP, GIF или TIFF');
  let blob=file;
  if(type==='heif'){
   // Native decoder first; lazy local fallback on browsers without HEIF support.
   try{return await bounded(bitmap(blob),5000);}catch(e){if(!window.heic2any)await bounded(load('heic2any.js'),10000);blob=await bounded(heic2any({blob,toType:'image/png'}),15000);if(Array.isArray(blob))blob=blob[0];}
  }
  if(type==='tiff'){
   const data=await file.arrayBuffer();
   const p=await new Promise((resolve,reject)=>{const worker=new Worker(new URL('tiff-worker.js',document.baseURI));const timer=setTimeout(()=>{worker.terminate();reject(Error('Обработка TIFF заняла слишком долго. Попробуйте JPG'));},15000);worker.onmessage=e=>{clearTimeout(timer);worker.terminate();e.data.error?reject(Error(e.data.error)):resolve(e.data);};worker.onerror=()=>{clearTimeout(timer);worker.terminate();reject(Error('Не удалось обработать TIFF'));};worker.postMessage(data,[data]);});
   const c=document.createElement('canvas');c.width=p.width;c.height=p.height;c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(p.rgba.buffer),p.width,p.height),0,0);
   // TIFF EXIF orientation, including mirrors, is applied explicitly.
   const orientation=p.orientation||1,swap=orientation>=5;const o=document.createElement('canvas');o.width=swap?c.height:c.width;o.height=swap?c.width:c.height;const x=o.getContext('2d');
   const transforms={2:[-1,0,0,1,c.width,0],3:[-1,0,0,-1,c.width,c.height],4:[1,0,0,-1,0,c.height],5:[0,1,1,0,0,0],6:[0,1,-1,0,c.height,0],7:[0,-1,-1,0,c.height,c.width],8:[0,-1,1,0,0,c.width]};if(transforms[orientation])x.setTransform(...transforms[orientation]);x.drawImage(c,0,0);return o;
  }
  return bounded(bitmap(blob),15000);
 }
 async function bitmap(blob){
  if(window.createImageBitmap)return createImageBitmap(blob,{imageOrientation:'from-image'});
  const url=URL.createObjectURL(blob);try{const i=new Image();i.src=url;await i.decode();return i;}finally{URL.revokeObjectURL(url);}
 }
 function lock(){ $('edit').disabled=loading||printing;$('clear').disabled=loading||printing;$('send-test').disabled=loading||printing||(!photo&&!$('message').value.trim())||Array.from($('message').value).length>200; }
 function render(){
  const mode=$('correction').value;
  $('mode-summary').textContent=mode==='auto'?'Автоматическая коррекция каждой фотографии · тестовая версия':'Прежняя обработка: контрастность 135%, затемнение 8';
  $('count').textContent=Array.from($('message').value).length+'/200';
  if(!source){photo=null;cachedSource=null;cachedMode=null;}
  else if(source!==cachedSource||mode!==cachedMode){const d=source.getContext('2d').getImageData(0,0,source.width,source.height);const data=mode==='auto'?MMAutoPhoto.correct(d.data,source.width,source.height).rgba:d.data;photo={width:source.width,height:source.height,raster:T.base64(T.dither(data,source.width,source.height,mode==='auto'?{}:T.photoDefaults))};cachedSource=source;cachedMode=mode;}
  if(Array.from($('message').value).length>200){$('status').textContent='Послание — не более 200 символов';receipt=null;$('preview').replaceChildren();lock();return;}
  if(photo||$('message').value.trim()){receipt=MMPrinting.receipt({kind:'gift',message:$('message').value,...(photo||{width:0,height:0,raster:''})});$('preview').replaceChildren(receipt);}else{receipt=null;$('preview').replaceChildren();}
  lock();
 }
 $('choose').onclick=()=>$('photo').click();
 $('photo').onchange=async()=>{
  const file=$('photo').files[0];if(!file)return;const gen=++generation;loading=true;source=null;photo=null;$('preview').replaceChildren();lock();$('status').textContent='Готовим фото на планшете…';
  try{const img=await image(file);try{const w=img.width||img.naturalWidth,h=img.height||img.naturalHeight;if(!w||!h||w*h>MAX_PIXELS)throw Error('Фото слишком велико для обработки. Выберите другое фото');const scale=Math.min(576/w,1536/h),c=document.createElement('canvas');c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(h*scale));const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0,c.width,c.height);if(gen!==generation)return;source=c;$('status').textContent='Фото готово. Коррекция выполнена автоматически. Можно печатать.';}finally{img.close?.();}}
  catch(e){$('photo').value='';$('status').textContent=/[А-Яа-я]/.test(e.message)?e.message:'Не удалось обработать фото. Попробуйте JPG или PNG';}
  finally{loading=false;render();}
 };
 $('remove').onclick=()=>{generation++;source=null;photo=null;$('photo').value='';$('status').textContent='Фото удалено';render();};
 $('gradient').onclick=()=>{generation++;const c=document.createElement('canvas');c.width=576;c.height=240;const x=c.getContext('2d'),d=x.createImageData(576,240);for(let y=0;y<240;y++)for(let z=0;z<576;z++){const i=(y*576+z)*4,v=Math.round(z/575*255);d.data[i]=d.data[i+1]=d.data[i+2]=v;d.data[i+3]=255;}x.putImageData(d,0,0);source=c;$('photo').value='';if(!$('message').value)$('message').value='ТЕСТ ПЕЧАТИ — НЕ ЗАКАЗ\nКириллица: Ёжик, роллы, соус.\nЛюбовь 🤍 💚 🍣';$('status').textContent='Градиент готов к печати';render();};
 for(const id of ['message','correction'])$(id).oninput=()=>{if(!printing&&!loading)render();};
 $('clear').onclick=()=>{generation++;source=null;photo=null;receipt=null;$('message').value='';$('photo').value='';$('status').textContent='Фото и текст очищены';render();};
 $('send-test').onclick=()=>{
  if(printing||loading||!receipt)return;
  if(unknown&&!confirm('Предыдущая печать могла состояться. Проверьте бумагу перед повтором. Напечатать ещё раз?'))return;
  if(!window.MissMakiPrinter){$('status').textContent='Для печати откройте фото-тест в Android-приложении MissMaki';return;}
  const id=MMCompat.uuid(),claim=MMCompat.uuid();current={id,claim};printing=true;lock();$('status').textContent='Передаём подарок принтеру…';
  current.timer=setTimeout(()=>complete(id,claim,false),20000);
  try{MissMakiPrinter.send(id,claim,T.base64(MMPrinting.bytes(receipt,{feedLines:0})));}catch(e){complete(id,claim,false);}
 };
 function complete(id,claim,ok){if(!current||current.id!==id||current.claim!==claim)return;clearTimeout(current.timer);current=null;printing=false;unknown=ok!==true;$('status').textContent=ok?'Данные отправлены. Проверьте качество на бумаге.':'Результат неизвестен. Проверьте принтер перед повтором.';lock();}
 MMPrinting.nativeResult=complete;
 window.MMPhotoTest={get photo(){return photo;},get printing(){return printing;}};
 $('correction').onchange=()=>{if(!printing&&!loading)render();};
 render();
})();
