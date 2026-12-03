/* Bounded 1-bit raster format. No executable image files reach the server/printer. */
(function(root){
 'use strict';
 function dither(rgba,width,height,{contrast=1,darkness=0}={}){
  if(!Number.isFinite(contrast)||contrast<.5||contrast>2||!Number.isFinite(darkness)||darkness<0||darkness>40)throw Error('Проверьте контрастность');
  if(!Number.isInteger(width)||width<1||width>576||!Number.isInteger(height)||height<1||height>1536||rgba.length!==width*height*4)throw Error('Размер изображения не поддерживается');
  const stride=Math.ceil(width/8),out=new Uint8Array(stride*height),row=new Float32Array(width+2),next=new Float32Array(width+2);
  for(let y=0;y<height;y++){
   for(let x=0;x<width;x++){
    const i=(y*width+x)*4,a=rgba[i+3]/255;
    const original=(rgba[i]*.299+rgba[i+1]*.587+rgba[i+2]*.114)*a+255*(1-a);
    const adjusted=contrast===1&&darkness===0?original:original>=250?255:Math.max(0,Math.min(255,(original-128)*contrast+128-darkness));
    const gray=adjusted+row[x+1];
    const black=gray<128,err=gray-(black?0:255);if(black)out[y*stride+(x>>3)]|=128>>(x&7);
    row[x+2]+=err*7/16;next[x]+=err*3/16;next[x+1]+=err*5/16;next[x+2]+=err/16;
   }
   row.set(next);next.fill(0);
  }
  return out;
 }
 function raster(bytes,width,height){
  if(!Number.isInteger(width)||width<1||width>576||!Number.isInteger(height)||height<1||height>1536||bytes.length!==Math.ceil(width/8)*height)throw Error('Повреждено изображение');
  const stride=Math.ceil(width/8),out=new Uint8Array(8+bytes.length);out.set([29,118,48,0,stride&255,stride>>8,height&255,height>>8]);out.set(bytes,8);return out;
 }
 function base64(bytes){let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);}
 function decode(s){return Uint8Array.from(atob(s),x=>x.charCodeAt(0));}
 root.MMThermal={dither,raster,base64,decode,photoDefaults:Object.freeze({contrast:1.35,darkness:8})};
 if(typeof module!=='undefined')module.exports=root.MMThermal;
})(typeof globalThis!=='undefined'?globalThis:window);
