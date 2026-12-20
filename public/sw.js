// Cache public fallback files and versioned app assets only.
const cacheName = 'kea-public-offline-v2'
self.addEventListener('install', e => {
  e.waitUntil(caches.open(cacheName).then(c => c.addAll(['/offline.html','/kea-192.png'])))
})
self.addEventListener('activate', e => {
  e.waitUntil((async()=>{
    for(const key of await caches.keys()){
      if(key.startsWith('kea-public-offline-') && key!==cacheName)await caches.delete(key)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('message', e=>{
 if(e.data==='KEA_UPDATE')e.waitUntil(self.skipWaiting())
})
self.addEventListener('fetch', e => {
  const r=e.request, u=new URL(r.url)
  if(r.method!=='GET'||u.origin!==self.location.origin)return
  if(!u.search && /^\/assets\/[a-zA-Z0-9_.-]+-[a-zA-Z0-9_-]{8}\.(js|css)$/.test(u.pathname)){
    e.respondWith((async()=>{
      let cache
      try{
        cache=await caches.open(cacheName)
        const hit=await cache.match(r)
        if(hit)return hit
      }catch{}
      const result=await fetch(r)
      if(cache&&result.ok&&!result.redirected&&/javascript|text\/css/i.test(result.headers.get('content-type')||'')){
        try{await cache.put(r,result.clone())}catch{}
      }
      return result
    })())
  }else if(r.mode==='navigate' && ['/', '/index.html'].includes(u.pathname)){
    e.respondWith(fetch(r).catch(()=>caches.open(cacheName).then(c=>c.match('/offline.html'))))
  }else if(u.pathname==='/kea-192.png'){
    e.respondWith(fetch(r).catch(()=>caches.open(cacheName).then(c=>c.match('/kea-192.png'))))
  }
})
