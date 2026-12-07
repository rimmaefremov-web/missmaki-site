document.addEventListener('DOMContentLoaded',async()=>{
 if(window.top!==window.self){document.documentElement.hidden=true;return;}
 const status=document.getElementById('printer-test-status'),b=document.getElementById('test-print');
 try{
  if(!await MM.rpc('is_staff'))throw Error('Сначала войдите в кухню под сотрудником');
  if(!window.MissMakiPrinter)throw Error('Откройте эту страницу в тестовом Android-приложении MissMaki Кухня — печать');
  b.disabled=false;status.textContent='Готово к технической проверке. Заказ не создаётся.';
  b.onclick=()=>{b.disabled=true;const id=MMCompat.uuid(),claim=MMCompat.uuid(),pixels=new Uint8ClampedArray(576*240*4);
   for(let y=0;y<240;y++)for(let x=0;x<576;x++){const i=(y*576+x)*4,v=Math.round(x/575*255);pixels[i]=pixels[i+1]=pixels[i+2]=v;pixels[i+3]=255;}
   const payload={kind:'gift',message:'ТЕСТ ПЕЧАТИ — НЕ ЗАКАЗ\nКириллица: Ёжик, роллы, соус.\nЛюбовь 🤍 💚 🍣',width:576,height:240,raster:MMThermal.base64(MMThermal.dither(pixels,576,240))};
   const old=MMPrinting.nativeResult;MMPrinting.nativeResult=(j,c,ok)=>{if(j!==id||c!==claim)return old(j,c,ok);status.textContent=ok?'Данные переданы. Физическую печать проверьте лично.':'Результат неизвестен. Проверьте принтер перед повтором.';b.disabled=false;};
   MissMakiPrinter.send(id,claim,MMThermal.base64(MMPrinting.bytes(MMPrinting.receipt(payload))));status.textContent='Передаём технический образец…';
  };
 }catch(e){status.textContent=MMCompat.message(e);}
});
