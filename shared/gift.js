/* Optional feature: absent/uninstalled/disabled server capability leaves checkout unchanged. */
(()=>{
 'use strict';
 if(window.MISSMAKI_KIOSK)return;
 let photo=null,working=false,pending=null,field,preview,message,status,upload,enabled=false,replacement=null,cancelButton,generation=0,cancelImage;
 let banner,dialog,committed=null,example,removeGift;
 try{const id=sessionStorage.getItem('mm-gift-replacement');if(/^[a-f0-9-]{36}$/.test(id||''))replacement=id;}catch(e){}
 const MAX_FILE=12*1024*1024,MAX_PIXELS=40000000;
 const load=name=>new Promise((resolve,reject)=>{const s=document.createElement('script');const finish=error=>{clearTimeout(timer);s.onload=s.onerror=null;if(error){s.remove();reject(error);}else resolve();};const timer=setTimeout(()=>finish(Error('Не удалось загрузить обработчик фото. Попробуйте JPG или PNG')),20000);s.src='shared/vendor/'+name;s.onload=()=>finish();s.onerror=()=>finish(Error('Не удалось загрузить обработчик фото. Попробуйте JPG или PNG'));document.head.append(s);});
 function cancelProcessing(){generation++;cancelImage?.();cancelImage=null;working=false;preview?.removeAttribute('aria-busy');if(upload)upload.disabled=false;}
 function preparedImage(file){
  return new Promise((resolve,reject)=>{
   let settled=false;
   const cancel=()=>finish(Error('Обработка фотографии отменена'));
   const finish=(error,img)=>{if(settled){img?.close?.();return;}settled=true;clearTimeout(timer);if(cancelImage===cancel)cancelImage=null;error?reject(error):resolve(img);};
   const timer=setTimeout(()=>{window.MMTechnical?.record('photo_timeout');finish(Error('Обработка фотографии заняла слишком долго. Выберите JPG или PNG либо удалите фото, чтобы отправить заказ без него.'));},45000);
   cancelImage=cancel;
   image(file).then(img=>finish(null,img),error=>finish(error));
  });
 }
 async function image(file){
  if(file.size>MAX_FILE)throw Error('Файл слишком большой. Выберите фото до 12 МБ');
  const head=new Uint8Array(await file.slice(0,32).arrayBuffer());
  const ascii=String.fromCharCode(...head),type=ascii.slice(0,4)==='RIFF'&&ascii.slice(8,12)==='WEBP'?'webp':head[0]===255&&head[1]===216?'jpeg':head[0]===137&&ascii.slice(1,4)==='PNG'?'png':ascii.startsWith('GIF8')?'gif':ascii.startsWith('BM')?'bmp':ascii.startsWith('II*\0')||ascii.startsWith('MM\0*')?'tiff':ascii.slice(4,8)==='ftyp'&&/hei[cf]|mif1|msf1|avif/.test(ascii)?'heif':null;
  if(!type)throw Error('Это не поддерживаемая фотография. Выберите JPG, PNG, HEIC, WEBP, BMP, GIF или TIFF');
  let blob=file;
  if(type==='heif'){
   // Native decoder first; lazy local fallback on browsers without HEIF support.
   try{return await bitmap(blob);}catch(e){if(!window.heic2any)await load('heic2any.js');blob=await heic2any({blob,toType:'image/png'});if(Array.isArray(blob))blob=blob[0];}
  }
  if(type==='tiff'){
   const data=await file.arrayBuffer();
   const p=await new Promise((resolve,reject)=>{const worker=new Worker('shared/tiff-worker.js');const timer=setTimeout(()=>{worker.terminate();reject(Error('Обработка TIFF заняла слишком долго. Попробуйте JPG'));},15000);worker.onmessage=e=>{clearTimeout(timer);worker.terminate();e.data.error?reject(Error(e.data.error)):resolve(e.data);};worker.onerror=()=>{clearTimeout(timer);worker.terminate();reject(Error('Не удалось обработать TIFF'));};worker.postMessage(data,[data]);});
   const c=document.createElement('canvas');c.width=p.width;c.height=p.height;c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(p.rgba.buffer),p.width,p.height),0,0);
   // TIFF EXIF orientation, including mirrors, is applied explicitly.
   const orientation=p.orientation||1,swap=orientation>=5;const o=document.createElement('canvas');o.width=swap?c.height:c.width;o.height=swap?c.width:c.height;const x=o.getContext('2d');
   const transforms={2:[-1,0,0,1,c.width,0],3:[-1,0,0,-1,c.width,c.height],4:[1,0,0,-1,0,c.height],5:[0,1,1,0,0,0],6:[0,1,-1,0,c.height,0],7:[0,-1,-1,0,c.height,c.width],8:[0,-1,1,0,0,c.width]};if(transforms[orientation])x.setTransform(...transforms[orientation]);x.drawImage(c,0,0);return o;
  }
  return bitmap(blob);
 }
 async function bitmap(blob){
  if(window.createImageBitmap)return createImageBitmap(blob,{imageOrientation:'from-image'});
  const url=URL.createObjectURL(blob);try{const i=new Image();i.src=url;await i.decode();return i;}finally{URL.revokeObjectURL(url);}
 }
 function snapshot(){return {message:committed?.message||'',width:committed?.photo?.width||0,height:committed?.photo?.height||0,raster:committed?.photo?.raster||''};}
 function restore(){
  cancelProcessing();photo=committed?.photo||null;message.value=committed?.message||'';message.oninput();
  field.querySelector('input[type=file]').value='';preview.replaceChildren(...(committed?.canvas?[committed.canvas]:[]));status.textContent='';
  removeGift.hidden=!committed;
 }
 function updateBanner(){banner.querySelector('strong').textContent=committed?'✓ Ваш подарок добавлен':'Ваше фото — бесплатно!';banner.querySelector('.mm-gift-action').textContent=committed?'Изменить подарок':'Добавить фотографию';banner.disabled=field.disabled;}
 function close(){restore();dialog.close();}
 function reset(){cancelProcessing();photo=null;committed=null;pending=null;replacement=null;try{sessionStorage.removeItem('mm-gift-replacement');}catch(e){}cancelButton?.remove();if(field){field.disabled=false;restore();dialog.close();updateBanner();}}
 async function capture(){
  if(!enabled)return null;if(working)throw Error('Подождите, фотография обрабатывается');
  const s=snapshot();if(Array.from(s.message).length>200)throw Error('Послание — не более 200 символов');
  if(!s.raster&&!s.message.trim()){pending=null;return null;}
  pending=s;field.disabled=true;updateBanner();
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(s)));return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
 }
 function offerDiscard(){
  if(cancelButton?.isConnected)return;try{const draft=JSON.parse(localStorage.getItem('mm-pending-submission'));if(draft?.payload?.giftFingerprint&&/^[a-f0-9-]{36}$/.test(draft.requestId||'')){cancelButton=document.createElement('button');cancelButton.type='button';cancelButton.textContent='Убрать подарок из повторной отправки';cancelButton.onclick=()=>{if(!confirm('Убрать подарок? Если предыдущий заказ уже сохранён, повторная отправка с тем же номером не создаст новый заказ.'))return;reset();replacement=draft.requestId;try{sessionStorage.setItem('mm-gift-replacement',replacement);}catch(e){}if(status)status.textContent='Подарок убран. Повторная отправка использует прежний номер запроса.';};document.getElementById('send').before(cancelButton);}}catch(e){}
 }
 window.MMGift={capture,reset,offerDiscard,payload(){return pending;},release(){if(field){field.disabled=false;updateBanner();}},get enabled(){return enabled;},get replacementRequest(){return replacement;}};
 async function init(){
  if(!window.MM?.enabled)return;
  offerDiscard();
  let cap;try{cap=await MM.rpc('gift_capabilities');}catch(e){return;}if(cap?.enabled!==true)return;enabled=true;
  let autoPhoto=false;try{autoPhoto=(await MM.rpc('print_features')).autoPhoto===true;}catch(e){}
  const css=document.createElement('link');css.rel='stylesheet';css.href='shared/gift.css?v=gift-banner1';document.head.append(css);
  banner=document.createElement('button');banner.type='button';banner.id='mm-gift-banner';banner.setAttribute('aria-haspopup','dialog');banner.setAttribute('aria-controls','mm-gift-dialog');
  banner.innerHTML='<img src="assets/gift-promo/banner-cacc98a0b700.webp" alt="Пример подарочной фотографии с собачкой" width="360" height="329" loading="lazy" decoding="async"><span class="mm-gift-banner-copy"><strong>Ваше фото — бесплатно!</strong><span>Добавьте частичку тепла к заказу ♡</span><span class="mm-gift-action">Добавить фотографию</span></span>';
  dialog=document.createElement('dialog');dialog.id='mm-gift-dialog';dialog.setAttribute('aria-labelledby','mm-gift-title');
  const dismiss=document.createElement('button');dismiss.type='button';dismiss.className='mm-gift-close';dismiss.setAttribute('aria-label','Закрыть окно подарка');dismiss.textContent='×';dismiss.onclick=close;dialog.append(dismiss);
  const eyebrow=document.createElement('p');eyebrow.className='mm-gift-eyebrow';eyebrow.textContent='ПОДАРОК ОТ MISSMAKI ♡';dialog.append(eyebrow);
  const title=document.createElement('h2');title.id='mm-gift-title';title.textContent='Добавьте своё фото к заказу — бесплатно!';dialog.append(title);
  const intro=document.createElement('div');intro.className='mm-gift-intro';
  example=document.createElement('img');example.alt='Пример чёрно-белой мини-фотографии MissMaki с посланием';example.width=530;example.height=625;example.decoding='async';intro.append(example);
  const steps=document.createElement('ul');for(const text of ['Загрузите любимую фотографию.','Добавьте короткое послание (до 200 символов).','Мы распечатаем её в чёрно-белом формате и вложим в ваш заказ ♡']){const li=document.createElement('li');li.textContent=text;steps.append(li);}intro.append(steps);dialog.append(intro);
  field=document.createElement('fieldset');field.id='mm-gift';field.setAttribute('aria-label','Подарочная фотография и послание');dialog.append(field);
  const file=document.createElement('input');file.type='file';file.accept='.jpg,.jpeg,.png,.heic,.heif,.webp,.bmp,.gif,.tif,.tiff,.avif';file.hidden=true;field.append(file);
  upload=document.createElement('button');upload.type='button';upload.className='mm-gift-upload';upload.textContent='Выбрать фотографию';upload.onclick=()=>file.click();field.append(upload);
  preview=document.createElement('div');preview.className='mm-gift-preview';field.append(preview);
  const remove=document.createElement('button');remove.type='button';remove.textContent='Удалить фотографию';remove.onclick=()=>{cancelProcessing();photo=null;file.value='';preview.replaceChildren();status.textContent='';};field.append(remove);
  const label=document.createElement('label');label.textContent='Ваше послание (необязательно)';message=document.createElement('textarea');message.placeholder='Напишите пожелание, признание в любви или просто приятные слова…';message.rows=2;label.append(message);field.append(label);const count=document.createElement('output');count.textContent='0/200';message.oninput=()=>{count.textContent=Array.from(message.value).length+'/200';message.setCustomValidity(Array.from(message.value).length>200?'Послание — не более 200 символов':'');};field.append(count);
  status=document.createElement('p');status.setAttribute('role','status');field.append(status);
  const apply=document.createElement('button');apply.type='button';apply.className='mm-gift-apply';apply.textContent='Добавить подарок к заказу';apply.onclick=()=>{
   if(working){status.textContent='Подождите, фотография обрабатывается';return;}
   if(Array.from(message.value).length>200){status.textContent='Послание — не более 200 символов';message.reportValidity();return;}
   if(!photo&&!message.value.trim()){status.textContent='Выберите фотографию или добавьте послание';return;}
   committed={photo,message:message.value,canvas:preview.querySelector('canvas')};updateBanner();close();
  };field.append(apply);
  removeGift=document.createElement('button');removeGift.type='button';removeGift.className='mm-gift-remove';removeGift.textContent='Удалить подарок';removeGift.hidden=true;removeGift.onclick=()=>{committed=null;restore();updateBanner();dialog.close();};field.append(removeGift);
  const small=document.createElement('p');small.className='mm-gift-free';small.textContent='Абсолютно бесплатно. Один подарок к заказу';field.append(small);
  const privacy=document.createElement('p');privacy.style.fontSize='12px';privacy.textContent='Фото и послание используются только для выполнения заказа. Оригинал остаётся на вашем устройстве; кухне передаётся уменьшенная чёрно-белая версия. После выполнения заказа она удаляется. Загружайте только фото, которые вы вправе передать. GIF и многостраничные файлы печатаются первым кадром/страницей.';field.append(privacy);
  file.onchange=async()=>{const f=file.files[0];if(!f)return;const gen=++generation;working=true;preview.setAttribute('aria-busy','true');upload.disabled=true;status.textContent='Готовим фотографию…';
   try{const img=await preparedImage(f);try{const iw=img.width||img.naturalWidth,ih=img.height||img.naturalHeight;if(!iw||!ih||iw*ih>MAX_PIXELS)throw Error('Фотография слишком велика для обработки');const scale=Math.min(576/iw,1536/ih),c=document.createElement('canvas');c.width=Math.max(1,Math.round(iw*scale));c.height=Math.max(1,Math.round(ih*scale));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);const rgba=ctx.getImageData(0,0,c.width,c.height),bits=MMThermal.dither(autoPhoto&&window.MMAutoPhoto?MMAutoPhoto.correct(rgba.data,c.width,c.height).rgba:rgba.data,c.width,c.height,autoPhoto&&window.MMAutoPhoto?{}:MMThermal.photoDefaults);for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){const i=(y*c.width+x)*4,v=bits[y*Math.ceil(c.width/8)+(x>>3)]&(128>>(x&7))?0:255;rgba.data[i]=rgba.data[i+1]=rgba.data[i+2]=v;rgba.data[i+3]=255;}ctx.putImageData(rgba,0,0);c.style.cssText='max-width:100%;height:auto;max-height:280px;object-fit:contain';c.setAttribute('aria-label','Предпросмотр чёрно-белой фотографии');if(gen!==generation)return;photo={width:c.width,height:c.height,raster:MMThermal.base64(bits)};preview.replaceChildren(c);status.textContent='Фото готово. Загрузите другое, чтобы заменить.';}finally{img.close?.();}}
   catch(e){if(gen===generation){file.value='';status.textContent=/[А-Яа-я]/.test(e.message)?e.message:'Не удалось обработать фото. Попробуйте JPG или PNG';}}
   finally{if(gen===generation){working=false;preview.removeAttribute('aria-busy');upload.disabled=false;}}
  };
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
  dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();});
  banner.onclick=()=>{if(field.disabled)return;restore();if(!example.hasAttribute('src'))example.src='assets/gift-promo/example-39b794ee0884.webp';dialog.showModal();dialog.scrollTop=0;};
  const send=document.getElementById('send');send.before(banner);document.body.append(dialog);
 }
 if(document.readyState!=='complete')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
