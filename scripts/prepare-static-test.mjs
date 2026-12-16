// Static hosting build. Only creates ignored dist-preview/, never rewrites the live site.
import {mkdtempSync,cpSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');const temporary=mkdtempSync(join(tmpdir(),'mm-static-'));
try{
 const output=join(temporary,'site');
 execFileSync(process.execPath,[join(root,'scripts/build-russian-preview.mjs'),'--setup','--output',output],{cwd:root,stdio:'pipe'});
 const destination=join(root,'dist-preview');rmSync(destination,{recursive:true,force:true});cpSync(output,destination,{recursive:true});
 // Public client/kiosk review must stay offline even if this browser retains
 // an old /setup connection to the database now used by the working shop.
 // The general preview exporter and staff-only setup remain available separately.
 const index=join(destination,'index.html');const html=readFileSync(index,'utf8');
 if(!html.includes('<script src="shared/preview-settings.js"></script>'))throw Error('Preview boundary not found');
 writeFileSync(index,html.replace('<script src="shared/preview-settings.js"></script>',''));
 console.log('Готова статическая тестовая копия: dist-preview. Клиентский сайт и киоск не отправляют заказы в базу. Публикация и DNS не изменены.');
}finally{rmSync(temporary,{recursive:true,force:true});}
