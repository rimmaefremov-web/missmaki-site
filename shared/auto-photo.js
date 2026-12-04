/* Offline experiment only. Does not change the storefront or the printer transport. */
(function(root){
 'use strict';
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 function correct(input,width,height){
  if(!Number.isInteger(width)||width<1||width>576||!Number.isInteger(height)||height<1||height>1536||input.length!==width*height*4)throw Error('Размер изображения не поддерживается');
  const n=width*height,hist=new Uint32Array(256),gray=new Uint8Array(n),out=new Uint8ClampedArray(n*4);
  for(let i=0;i<n;i++){const j=i*4,a=input[j+3]/255;const v=Math.round((input[j]*.299+input[j+1]*.587+input[j+2]*.114)*a+255*(1-a));gray[i]=v;if(v>1&&v<254)hist[v]++;}
  let samples=hist.reduce((sum,v)=>sum+v,0);if(!samples){for(const v of gray)hist[v]++;samples=n;}
  function percentile(p){let count=0;for(let i=0;i<256;i++){count+=hist[i];if(count>=Math.max(1,samples*p))return i;}return 255;}
  const low=percentile(.005),high=percentile(.995),median=percentile(.5);
  // Retain original black/white endpoints; bounded expansion avoids lifting sensor noise aggressively.
  const black=Math.min(low*.65,150),white=Math.max(high,black+64);
  const mid=clamp((median-black)/(white-black),.03,.97);
  const gamma=clamp(Math.log(.55)/Math.log(mid),.55,1.8),flat=high-low<4;
  const curve=new Uint8Array(256);
  for(let v=0;v<256;v++)curve[v]=flat?v:v===0?0:v>=254?255:Math.round(255*Math.pow(clamp((v-black)/(white-black),0,1),gamma));
  // Contrast-limited local equalization. Broad tiles, low blend and bilinear interpolation
  // keep shadow/hair texture without tile edges or strong local halos. No face recognition.
  const cols=Math.max(1,Math.min(8,Math.floor(width/48))),rows=Math.max(1,Math.min(8,Math.floor(height/48))),maps=[];
  for(let ty=0;ty<rows;ty++)for(let tx=0;tx<cols;tx++){
   const x0=Math.floor(tx*width/cols),x1=Math.floor((tx+1)*width/cols),y0=Math.floor(ty*height/rows),y1=Math.floor((ty+1)*height/rows),count=(x1-x0)*(y1-y0),bins=new Uint32Array(256);
   for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)bins[curve[gray[y*width+x]]]++;
   const limit=Math.max(1,Math.floor(count*2/256));let excess=0;
   for(let i=0;i<256;i++)if(bins[i]>limit){excess+=bins[i]-limit;bins[i]=limit;}
   const add=Math.floor(excess/256),rem=excess%256;let sum=0;const map=new Float32Array(256);
   for(let i=0;i<256;i++){sum+=bins[i]+add+(i<rem?1:0);map[i]=sum*255/count;}maps.push(map);
  }
  for(let y=0;y<height;y++){
   const fy=clamp((y+.5)*rows/height-.5,0,rows-1),ya=Math.floor(fy),yb=Math.min(ya+1,rows-1),dy=fy-ya;
   for(let x=0;x<width;x++){
    const i=y*width+x,j=i*4,v=curve[gray[i]],fx=clamp((x+.5)*cols/width-.5,0,cols-1),xa=Math.floor(fx),xb=Math.min(xa+1,cols-1),dx=fx-xa;
    const top=maps[ya*cols+xa][v]*(1-dx)+maps[ya*cols+xb][v]*dx,bottom=maps[yb*cols+xa][v]*(1-dx)+maps[yb*cols+xb][v]*dx;
    const value=flat||gray[i]===0||gray[i]>=254?v:clamp(Math.round(v*.82+(top*(1-dy)+bottom*dy)*.18),0,255);
    out[j]=out[j+1]=out[j+2]=value;out[j+3]=255;
   }
  }
  return {rgba:out,stats:{low,high,median,black,white,gamma,flat},version:'auto-1'};
 }
 root.MMAutoPhoto=Object.freeze({correct});
 if(typeof module!=='undefined')module.exports=root.MMAutoPhoto;
})(typeof globalThis!=='undefined'?globalThis:window);
