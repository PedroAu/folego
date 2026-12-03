const CACHE_PREFIX='folego-shell-';
// Replaced by scripts/precache.mjs from the exact build bytes; an unbuilt worker cannot install.
const RELEASE='unbuilt';
const DOCUMENT_CSP='unbuilt';
const PRECACHE=[];
const HASHES={};
const CACHE=CACHE_PREFIX+RELEASE;
const PATHS=new Set(PRECACHE);
const LEGACY_CACHES=new Set(['folego-cloud-v1','folego-cloud-v2']);
function allowed(url){return url.origin===self.location.origin&&!url.username&&!url.password&&!url.search&&!url.href.includes('?')&&PATHS.has(url.pathname);}
async function verified(response,path){
 try{
  if(!response||!response.ok||response.redirected)return false;
  // Bytes alone do not establish the document security policy, including in an existing cache.
  if(path==='/'&&response.headers.get('Content-Security-Policy')!==DOCUMENT_CSP)return false;
  const url=new URL(response.url);
  if(!allowed(url)||url.pathname!==path)return false;
  const control=response.headers.get('Cache-Control')||'';
  if(/(?:^|,)\s*private\b/i.test(control)||(path!=='/'&&/(?:^|,)\s*no-store\b/i.test(control)))return false;
  const bytes=await response.clone().arrayBuffer();
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('')===HASHES[path];
 }catch{return false;}
}
async function complete(cache){
 const keys=await cache.keys();
 if(keys.length!==PRECACHE.length||keys.some(key=>!allowed(new URL(key.url))))return false;
 for(const path of PRECACHE)if(!await verified(await cache.match(path),path))return false;
 return true;
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 if(!/^[a-f0-9]{64}$/.test(RELEASE)||!PRECACHE.length||PATHS.size!==PRECACHE.length||!PATHS.has('/'))throw new Error('Shell sem build válido.');
 const existed=(await caches.keys()).includes(CACHE);
 const cache=await caches.open(CACHE);
 if(await complete(cache))return;
 // Keep any existing same-release entries intact until completion; even a partially evicted active cache is preserved.
 const original=new Set((await cache.keys()).map(request=>request.url));
 try{
  for(const path of PRECACHE){
   const response=await fetch(new Request(new URL(path,self.location.origin),{cache:'reload',credentials:'same-origin',redirect:'manual'}));
   if(!await verified(response,path))throw new Error('O shell estático não foi confirmado.');
   await cache.put(path,response);
  }
  for(const request of await cache.keys())if(!allowed(new URL(request.url)))await cache.delete(request);
  if(!await complete(cache))throw new Error('O shell estático está incompleto.');
 }catch(error){
  if(!existed)await caches.delete(CACHE);
  else for(const request of await cache.keys())if(!original.has(request.url))await cache.delete(request);
  throw error;
 }
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 if(!await complete(cache))throw new Error('O shell estático está incompleto.');
 const keys=await caches.keys();
 await Promise.all(keys.filter(key=>key!==CACHE&&(new RegExp(`^${CACHE_PREFIX}[a-f0-9]{64}$`).test(key)||LEGACY_CACHES.has(key))).map(key=>caches.delete(key)));
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||!allowed(url))return;
 event.respondWith((async()=>{
  let response;
  try{response=await fetch(event.request);}catch{
   const cache=await caches.open(CACHE),cached=await cache.match(url.pathname);
   return await verified(cached,url.pathname)?cached:Response.error();
  }
  if(await verified(response,url.pathname)){
   const copy=response.clone();
   event.waitUntil(caches.open(CACHE).then(cache=>cache.put(url.pathname,copy)).catch(()=>{}));
  }
  // Login/personalized HTML, HTTP errors and quota failures keep their normal network behavior.
  return response;
 })());
});
