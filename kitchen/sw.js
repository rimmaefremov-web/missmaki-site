// Cache ONLY the shell. Never cache API, staff sessions, customer data or config.
const CACHE='missmaki-kitchen-pushdraft1';
const SHELL=['/kitchen/','/kitchen/kitchen.css?v=courier1','/kitchen/kitchen.js?v=pushdraft1','/kitchen/push.js?v=pushdraft1','/kitchen/alarm.js','/kitchen/icon-192.png','/kitchen/manifest.webmanifest','/shared/thermal.js?v=launch12','/kitchen/printing.js?v=courier1'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)));});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('missmaki-kitchen-')&&k!==CACHE).map(k=>caches.delete(k)))));});
self.addEventListener('fetch',event=>{if(event.request.method!=='GET')return;const url=new URL(event.request.url);if(url.origin!==self.location.origin||!SHELL.some(p=>new URL(p,self.location.origin).pathname===url.pathname))return;event.respondWith(fetch(event.request).then(response=>{if(response.ok){const copy=response.clone();event.waitUntil(caches.open(CACHE).then(c=>c.put(event.request,copy)));}return response;}).catch(()=>caches.match(event.request)));});

// Keep payload minimal; no customer names, phone numbers, addresses or order contents.
self.addEventListener('push',event=>{
 let p={};try{p=event.data?.json()||{};}catch(_){}
 const title=typeof p.title==='string'?p.title.slice(0,100):'MissMaki';
 const body=typeof p.body==='string'?p.body.slice(0,200):'Откройте кухню.';
 event.waitUntil(self.registration.showNotification(title,{body,tag:typeof p.tag==='string'?p.tag.slice(0,150):'missmaki',icon:'/kitchen/icon-192.png',data:{path:'/kitchen/'}}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{const target=new URL('/kitchen/',self.location.origin).href;
 const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
 const existing=windows.find(c=>new URL(c.url).origin===self.location.origin&&new URL(c.url).pathname.startsWith('/kitchen/'));
 if(existing){await existing.focus();return;}await self.clients.openWindow(target);
 })());
});