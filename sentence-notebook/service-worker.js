'use strict';

// Bump this release whenever the app shell changes. Serve the shell as a unit,
// so an offline launch cannot mix HTML, CSS and modules from different releases.
const scope = self.registration.scope;
const prefix = 'sentence-notebook-english:' + scope;
const cacheName = prefix + 'v4';
const home = new URL('./',scope).href;
const index = new URL('index.html',scope).href;
const assets = new Set(['index.html','style.css','app.mjs','model.mjs','audio.mjs','offline-voice.mjs','legacy-parser.mjs',
  'manifest.webmanifest','icon.svg','vendor/espeak/espeakng.worker.js','vendor/espeak/espeakng.worker.data'].map(path=>new URL(path,scope).href));

self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(cacheName);
    await cache.addAll([...assets].map(url=>new Request(url,{cache:'reload'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(key=>key.startsWith(prefix)&&key!==cacheName).map(key=>caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);url.search='';
  const key=url.href===home?index:url.href;
  if(!assets.has(key))return;
  event.respondWith((async()=>{
    const cache=await caches.open(cacheName);
    return await cache.match(key)||fetch(event.request);
  })());
});
