const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');

test('menu photos are immutable local files; initial HTML contains no embedded photo bytes',()=>{
 const html=fs.readFileSync('index.html','utf8'),manifest=JSON.parse(fs.readFileSync('ops/public-assets.json'));
 assert(Buffer.byteLength(html)<100000);assert(!html.includes('data:image/'));
 const photos=JSON.parse(html.match(/const approvedPhotos=(.*?);\n/)[1]);
 for(const name of Object.values(photos)){
  assert(/^assets\/menu\/[a-f0-9]{20}\.(webp|jpg|png)$/.test(name));assert(manifest.includes(name));
  assert(name.includes(crypto.createHash('sha256').update(fs.readFileSync(name)).digest('hex').slice(0,20)));
 }
 assert(html.includes('loading="lazy"'));assert(html.includes('shared/cart-state.js?v=stability1'));
});

test('kitchen keeps the three second fallback and independent print queue',()=>{
 const api=fs.readFileSync('shared/api.js','utf8'),kitchen=fs.readFileSync('kitchen/kitchen.js','utf8'),printing=fs.readFileSync('kitchen/printing.js','utf8');
 assert(api.includes('interval=3000'));assert(kitchen.includes("['new','reviews'].includes(tab)?{data:[],error:null}"));
 assert(printing.includes("'print_outstanding'"));assert(printing.includes("'print_claim'"));
});
