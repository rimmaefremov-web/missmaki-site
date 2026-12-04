const {test,expect}=require('@playwright/test'),fs=require('node:fs');
const base='https://appassets.androidplatform.net/assets/printer-test.html',assetsBase='https://appassets.androidplatform.net/assets/gift-codecs/';
function html(){let s=fs.readFileSync('android-printer/printer-test.html','utf8');for(const [marker,path] of [['COMPAT','shared/compat.js'],['THERMAL','shared/thermal.js'],['PRINTING','kitchen/printing.js'],['AUTO_PHOTO','android-printer/auto-photo.js'],['PHOTO_TEST','android-printer/photo-test.js']])s=s.replace('/* '+marker+' */',fs.readFileSync(path,'utf8'));return s;}
async function open(page,context,ack=true){
 await context.addInitScript(({ack})=>{window.__sent=[];window.MissMakiPrinter={send(id,claim,data){__sent.push({id,claim,data});if(ack)queueMicrotask(()=>MMPrinting.nativeResult(id,claim,true));}};},{ack});
 const assets={'vendor/heic2any.js':'shared/vendor/heic2any.js','vendor/pako.js':'shared/vendor/pako.js','vendor/UTIF.js':'shared/vendor/UTIF.js','tiff-worker.js':'shared/tiff-worker.js'};
 await context.route('**/*',r=>{const url=r.request().url();if(url.startsWith('blob:')||url.startsWith('data:'))return r.continue();if(url===base)return r.fulfill({contentType:'text/html',body:html()});if(url.startsWith(assetsBase)&&assets[url.slice(assetsBase.length)])return r.fulfill({contentType:'application/javascript',body:fs.readFileSync(assets[url.slice(assetsBase.length)])});return r.abort();});
 await page.goto(base);await expect(page.locator('#send-test')).toBeDisabled();
}
test('photo test: gallery formats, aspect/orientation, replacement/removal, no API or auto print',async({page,context})=>{
 test.setTimeout(90000);await open(page,context);
 for(const ext of ['jpg','png','webp','bmp','gif','heic','tiff']){await page.locator('#photo').setInputFiles('tests/fixtures/gifts/sample.'+ext);await expect(page.locator('#status'),ext).toContainText('Фото готово',{timeout:30000});expect(await page.evaluate(()=>[MMPhotoTest.photo.width,MMPhotoTest.photo.height])).toEqual([576,864]);await expect(page.locator('#preview canvas')).toHaveCount(1);}
 await page.locator('#photo').setInputFiles('tests/fixtures/gifts/rotated.tiff');await expect(page.locator('#status')).toContainText('Фото готово');expect(await page.evaluate(()=>[MMPhotoTest.photo.width,MMPhotoTest.photo.height])).toEqual([576,384]);
 expect(await page.evaluate(()=>__sent.length)).toBe(0);expect(await page.evaluate(()=>typeof MM)).toBe('undefined');expect(await page.evaluate(()=>[localStorage.length,sessionStorage.length])).toEqual([0,0]);
 await page.locator('#remove').click();await expect(page.locator('#preview canvas')).toHaveCount(0);await expect(page.locator('#send-test')).toBeDisabled();
 await page.locator('#photo').setInputFiles({name:'fake.jpg',mimeType:'image/jpeg',buffer:Buffer.from('<svg onload="alert(1)"></svg>')});await expect(page.locator('#status')).toContainText('не поддерживаемая');await expect(page.locator('#preview canvas')).toHaveCount(0);
});
test('photo test: 200 Unicode chars, contrast preview, minimal top/feed and local native send',async({page,context})=>{
 await open(page,context);await page.locator('#gradient').click();const old=await page.evaluate(()=>MMPhotoTest.photo.raster);await page.locator('#correction').selectOption('legacy');expect(await page.evaluate(()=>MMPhotoTest.photo.raster)).not.toBe(old);expect(await page.evaluate(()=>__sent.length)).toBe(0);
 await page.locator('#message').fill('💚'.repeat(200));await expect(page.locator('#count')).toHaveText('200/200');await expect(page.locator('#send-test')).toBeEnabled();await page.locator('#message').fill('я'.repeat(201));await expect(page.locator('#send-test')).toBeDisabled();await page.locator('#message').fill('С любовью 🤍');
 const preview=await page.locator('#preview canvas').evaluate(c=>{const p=c.getContext('2d').getImageData(0,0,c.width,1).data;return {w:c.width,h:c.height,ink:Array.from(p).some((v,i)=>i%4!==3&&v<128)};});expect(preview.ink).toBe(true);
 const previewBytes=await page.locator('#preview canvas').evaluate(c=>MMThermal.base64(MMPrinting.bytes(c,{feedLines:0})));
 await page.locator('#send-test').click();await expect(page.locator('#status')).toContainText('Данные отправлены');expect(await page.evaluate(()=>__sent[0].data)).toBe(previewBytes);const packet=await page.evaluate(()=>{const a=MMThermal.decode(__sent[0].data);return {start:Array.from(a.slice(0,5)),end:Array.from(a.slice(-4)),length:a.length};});expect(packet.start).toEqual([27,64,27,97,1]);expect(packet.end).toEqual([29,86,66,0]);expect(packet.length).toBe(5+72*preview.h+8*Math.ceil(preview.h/1536)+4);expect(await page.evaluate(()=>__sent.length)).toBe(1);
 await page.locator('#clear').click();await expect(page.locator('#message')).toHaveValue('');await expect(page.locator('#photo')).toHaveValue('');await expect(page.locator('#preview canvas')).toHaveCount(0);
});
test('photo test: text only and ambiguous handoff require deliberate repeat, never auto-retry',async({page,context})=>{
 await open(page,context,false);await page.locator('#message').fill('Только послание');await page.evaluate(()=>{document.getElementById('send-test').click();document.getElementById('send-test').click();});expect(await page.evaluate(()=>__sent.length)).toBe(1);await expect(page.locator('#send-test')).toBeDisabled();
 await page.evaluate(()=>MMPrinting.nativeResult(__sent[0].id,__sent[0].claim,false));await expect(page.locator('#status')).toContainText('Результат неизвестен');page.once('dialog',d=>d.dismiss());await page.locator('#send-test').click();expect(await page.evaluate(()=>__sent.length)).toBe(1);page.once('dialog',d=>d.accept());await page.locator('#send-test').click();expect(await page.evaluate(()=>__sent.length)).toBe(2);
});
