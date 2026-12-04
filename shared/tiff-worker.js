/* TIFF decompression is isolated and can be terminated; no network uploads. */
importScripts('vendor/pako.js','vendor/UTIF.js');
onmessage=({data})=>{
 try{
  const pages=UTIF.decode(data),p=pages[0];
  if(!p||!p.t256?.[0]||!p.t257?.[0]||p.t256[0]*p.t257[0]>40000000)throw Error('Фотография слишком велика для обработки');
  UTIF.decodeImage(data,p);if(!p.width||!p.height||p.width*p.height>40000000)throw Error('Размер TIFF не поддерживается');
  const rgba=UTIF.toRGBA8(p);postMessage({width:p.width,height:p.height,orientation:p.t274?.[0]||1,rgba},[rgba.buffer]);
 }catch(e){postMessage({error:'Не удалось обработать TIFF. Попробуйте JPG или PNG'});}
};
