// Replaced at package time with a release-specific public shell manifest.
/* global caches, self, fetch, Request, URL, AbortController, setTimeout, clearTimeout */
const {release,urls}=/* SHELL_MANIFEST */ null;
const prefix='stark-kiosk-shell-';
const cacheName=prefix+release;
const shell=urls[0];
const assetPaths=new Set(urls.slice(1));

self.addEventListener('install',event=>{
  // addAll is atomic; do not replace the working worker on a failed update.
  event.waitUntil((async()=>{
    const existed=await caches.has(cacheName);
    const cache=await caches.open(cacheName);
    try{
      await cache.addAll(urls.map(url=>new Request(url,{cache:'reload',credentials:'omit',redirect:'error'})));
    }catch(error){
      // A failed install must not accumulate empty release caches over a
      // long-lived kiosk's deployments or delete a previously working cache.
      if(!existed)await caches.delete(cacheName).catch(()=>{});
      throw error;
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    // Queued installs may coexist; they must not be deleted by another
    // version's activation. Retain the immediately previous working cache.
    const keys=(await caches.keys()).filter(key=>key.startsWith(prefix));
    const current=keys.indexOf(cacheName);
    await Promise.all(keys.slice(0,Math.max(0,current-1)).map(key=>caches.delete(key)));
    await self.clients.claim();
  })());
});

async function launch(request,explicitReload){
  const cache=await caches.open(cacheName);
  const saved=await cache.match(shell);
  if(!saved)return fetch(request);
  if(!explicitReload)return saved;
  // Existing update/reset links should still load a fresh document when the
  // network works, but should never strand an already-installed offline kiosk.
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),1800);
  try{
    const fresh=await fetch(request,{signal:controller.signal,cache:'no-store',redirect:'error'});
    const contentType=fresh.headers.get('content-type')||'';
    return fresh.ok&&contentType.includes('text/html')?fresh:saved;
  }catch{
    return saved;
  }finally{
    clearTimeout(timer);
  }
}

self.addEventListener('fetch',event=>{
  const request=event.request;
  const url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin)return;
  if(request.mode==='navigate'&&(url.pathname==='/kiosk/'||url.pathname==='/kiosk/index.html')){
    event.respondWith(launch(request,url.searchParams.has('stark_reload')).catch(()=>fetch(request)));
    return;
  }
  if(!url.search&&assetPaths.has(url.pathname)){
    event.respondWith(caches.open(cacheName).then(cache=>cache.match(url.pathname)).catch(()=>undefined).then(saved=>saved||fetch(request)));
  }
  // All API, attendance and other pages bypass the worker entirely.
});
