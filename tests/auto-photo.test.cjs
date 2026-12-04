const {test}=require('node:test'),assert=require('node:assert/strict');
const A=require('../android-printer/auto-photo.js'),T=require('../shared/thermal.js');
function pixels(w,h,fn){const p=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,v=fn(x,y);p[i]=p[i+1]=p[i+2]=v;p[i+3]=255;}return p;}
const average=p=>{let sum=0;for(let i=0;i<p.length;i+=4)sum+=p[i];return sum/(p.length/4);};
test('automatic photo curve responds to dark and overexposed inputs without changing originals',()=>{
 for(const [low,high,direction] of [[12,64,1],[190,248,-1]]){
  const p=pixels(192,192,x=>low+(high-low)*x/191),saved=p.slice(),r=A.correct(p,192,192);
  assert((average(r.rgba)-average(p))*direction>20);assert.deepEqual(p,saved);assert.equal(r.rgba.length,p.length);
  assert(r.stats.gamma>=.55&&r.stats.gamma<=1.8);
  assert(new Set(Array.from(r.rgba).filter((_,i)=>i%4===0)).size>40,'must retain tonal distinctions');
  assert.deepEqual(A.correct(p,192,192).rgba,r.rgba);
 }
});
test('flat fields, transparent white, black and highlight endpoints do not gain artificial texture',()=>{
 for(const level of [0,64,128,255]){const p=pixels(96,96,()=>level),r=A.correct(p,96,96);assert.deepEqual(r.rgba,p);}
 const transparent=pixels(48,48,()=>0);for(let i=3;i<transparent.length;i+=4)transparent[i]=0;assert.deepEqual(A.correct(transparent,48,48).rgba,pixels(48,48,()=>255));
});
test('local detail enhancement stays bounded and has no tile-boundary discontinuities on a ramp',()=>{
 const p=pixels(576,192,x=>x/575*255),r=A.correct(p,576,192).rgba;
 for(let x=1;x<576;x++)assert(Math.abs(r[(96*576+x)*4]-r[(96*576+x-1)*4])<=4);
 const dark=pixels(192,192,(x,y)=>30+Math.floor(x/8)%8+(y%2?2:0)),r2=A.correct(dark,192,192).rgba;
 assert(new Set(Array.from(r2).filter((_,i)=>i%4===0)).size>=8,'shadow texture must not collapse');
 assert.equal(T.dither(r,576,192).length,72*192);
});
test('automatic processor enforces raster bounds and handles maximum supported image',()=>{
 assert.throws(()=>A.correct([],577,1));assert.throws(()=>A.correct([],576,1537));assert.throws(()=>A.correct([],1,1));
 const r=A.correct(pixels(576,1536,(x,y)=>(x+y)%256),576,1536);assert.equal(r.rgba.length,576*1536*4);assert.equal(T.dither(r.rgba,576,1536).length,110592);
});

test('white framing does not determine face exposure; packed raster contains only bounded grayscale',()=>{
 const small=pixels(96,96,x=>45+x*.5),frame=pixels(192,192,()=>255);
 for(let y=0;y<96;y++)for(let x=0;x<96;x++){const i=((y+48)*192+x+48)*4,j=(y*96+x)*4;frame.set(small.subarray(j,j+4),i);}
 const a=A.correct(small,96,96),b=A.correct(frame,192,192);assert.equal(a.stats.median,b.stats.median);assert.equal(a.stats.gamma,b.stats.gamma);
 for(let i=0;i<b.rgba.length;i+=4){assert.equal(b.rgba[i],b.rgba[i+1]);assert.equal(b.rgba[i],b.rgba[i+2]);assert.equal(b.rgba[i+3],255);}
});
