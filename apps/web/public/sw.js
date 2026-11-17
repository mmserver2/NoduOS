const CACHE='nodeos-shell-portal-premium-v1';
self.addEventListener('install',event=>{self.skipWaiting();event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(['/','/manifest.webmanifest','/nodeos-icon.svg'])))});
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('nodeos-shell-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{if(event.request.method!=='GET'||new URL(event.request.url).origin!==location.origin)return;event.respondWith(fetch(event.request).catch(()=>caches.match(event.request)));});
self.addEventListener('push',event=>{
 let value={};try{value=event.data?.json()||{};}catch{}
 const id=typeof value.alertId==='string'&&/^[0-9a-f-]{36}$/i.test(value.alertId)?value.alertId:null;
 event.waitUntil(self.registration.showNotification('NodeOS',{body:'Você tem uma nova notificação.',icon:'/nodeos-icon.svg',tag:id||'nodeos-alert',data:{alertId:id}}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});const target=windows.find(item=>new URL(item.url).origin===self.location.origin);if(target){await target.focus();target.postMessage({type:'NODEOS_OPEN_NOTIFICATIONS'});}else await self.clients.openWindow('/?notifications=1');})());
});
