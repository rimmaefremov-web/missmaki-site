// Exports a TEST-only static copy. Does not contact a provider, change DNS or deploy.
import {readFileSync,writeFileSync,copyFileSync,mkdtempSync,mkdirSync,renameSync,rmSync,existsSync,lstatSync,realpathSync} from 'node:fs';
import {dirname,resolve,join,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {configuration} from './kitchen-config.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const rawArgs=process.argv.slice(2);const databaseGuest=rawArgs.includes('--database-guests');const args=rawArgs.filter(a=>a!=='--database-guests'),setup=args[0]==='--setup';
if(setup?(args.length!==3||args[1]!=='--output'):(args.length!==4||args[2]!=='--output'))throw Error('node scripts/build-russian-preview.mjs --setup --output NEW_OUTPUT_DIRECTORY; либо HTTPS_API_URL PUBLIC_ANON_KEY --output NEW_OUTPUT_DIRECTORY');
const [url,key]=args;if(!setup)configuration(url,key,'test');
const out=resolve(args[setup?2:3]);
if(!relative(root,out).startsWith('..')||out===root||existsSync(out))throw Error('Выберите новую папку вне репозитория: исходный сайт не изменяется');
mkdirSync(dirname(out),{recursive:true});
const temp=mkdtempSync(join(dirname(out),'.mm-preview-'));
try{
 // Keep previews on the same reviewed public boundary as production.
 const runtime=JSON.parse(readFileSync(join(root,'ops/public-assets.json'),'utf8'));
 if(!Array.isArray(runtime)||new Set(runtime).size!==runtime.length)throw Error('Некорректный список публичных файлов');
 for(const name of runtime){
  if(name==='CNAME')continue;
  if(typeof name!=='string'||name.startsWith('/')||name.includes('\\')||name.split('/').includes('..')||(name.startsWith('.')&&name!=='.nojekyll')||['docs','supabase','scripts','ops','.github'].includes(name.split('/')[0])||/\.(?:sql|md|map|env|pgp|pem|jks|keystore)$/i.test(name))throw Error('Непубличный файл в тестовой сборке');
  const source=join(root,name);
  if(!lstatSync(source).isFile()||lstatSync(source).isSymbolicLink()||relative(root,realpathSync(source)).startsWith('..'))throw Error('Небезопасный путь тестовой сборки');
  const destination=join(temp,name);mkdirSync(dirname(destination),{recursive:true});copyFileSync(source,destination);
 }
 mkdirSync(join(temp,'test'));copyFileSync(join(root,'test/index.html'),join(temp,'test/index.html'));
 mkdirSync(join(temp,'test/photo'));copyFileSync(join(root,'preview-tools/photo.html'),join(temp,'test/photo/index.html'));copyFileSync(join(root,'preview-tools/photo.js'),join(temp,'test/photo/demo.js'));
 mkdirSync(join(temp,'test/confirmation'));
 for(const [source,target] of [['preview-tools/confirmation.html','index.html'],['shared/order-confirmation.css','order-confirmation.css'],['preview-tools/confirmation.css','confirmation.css'],['preview-tools/confirmation.js','demo.js'],['shared/order-timing.js','order-timing.js'],['shared/order-confirmation.js','order-confirmation.js']])copyFileSync(join(root,source),join(temp,'test/confirmation',target));
 mkdirSync(join(temp,'scripts'));for(const name of ['enable-kitchen.mjs','kitchen-config.mjs'])copyFileSync(join(root,'scripts',name),join(temp,'scripts',name));
 execFileSync(process.execPath,['scripts/enable-kitchen.mjs',setup?'':url,setup?'':key,setup?'--preview-setup':'--preview'],{cwd:temp,stdio:'pipe'});
 {const file=join(temp,'shared/config.js');let text=readFileSync(file,'utf8');if(!text.includes('"deploymentMode":"test"'))throw Error('Ожидалась тестовая конфигурация');text=text.replace('"deploymentMode":"test"','"deploymentMode":"test","guestMode":'+JSON.stringify(databaseGuest?'database-token':'supabase-anonymous'));writeFileSync(file,text);}
 mkdirSync(join(temp,'setup'));
 for(const name of ['setup.html','setup.js'])copyFileSync(join(root,'preview-tools',name),join(temp,'setup',name==='setup.html'?'index.html':name));
 copyFileSync(join(root,'preview-tools/settings.js'),join(temp,'shared/preview-settings.js'));
 for(const name of ['diagnostics.html','diagnostics.js','diagnostics-suite.js','guest-diagnostics-suite.js','access.html','access.js'])copyFileSync(join(root,'preview-tools',name),join(temp,'kitchen',name));
 for(const [name,prefix] of [['index.html','shared/'],['kitchen/index.html','../shared/']]){
  const file=join(temp,name);let html=readFileSync(file,'utf8');
  const configTag='<script src="'+prefix+'config.js"'+(name.startsWith('kitchen')?' defer':'')+'></script>';
  if(!html.includes(configTag))throw Error('Не найдено подключение конфигурации в '+name);
  html=html.replace(configTag,configTag+'<script src="'+prefix+'preview-settings.js"'+(name.startsWith('kitchen')?' defer':'')+'></script>');
  if(name.startsWith('kitchen'))html=html.replace('<main>', '<main><p><a href="../setup/">Настройки тестовой базы</a> · <a href="diagnostics.html">Проверка прав и времени</a></p>');
  writeFileSync(file,html);
 }
 rmSync(join(temp,'scripts'),{recursive:true});
 writeFileSync(join(temp,'robots.txt'),'User-agent: *\nDisallow: /\n');
 const backup=join(temp,'kitchen/backup.html');writeFileSync(backup,readFileSync(backup,'utf8').replace('<script src="../shared/config.js" defer></script>','<script src="../shared/config.js" defer></script><script src="../shared/preview-settings.js" defer></script>'));
 // No CNAME, repository metadata, tests, secrets or live provider credentials are exported.
 renameSync(temp,out);
 console.log('Тестовая статическая копия подготовлена: '+out+'. Не опубликована; DNS не изменён.');
}finally{if(existsSync(temp))rmSync(temp,{recursive:true,force:true});}
