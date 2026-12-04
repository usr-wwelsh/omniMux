/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />
import { immutable, assets } from '$app/manifest';
import { version } from '$app/env';
import { routeRequest } from './lib/swRouting';

const sw = self as unknown as ServiceWorkerGlobalScope;
const CACHE = `omnimux-shell-${version}`;
const SHELL = '/index.html';
const precache = [...immutable, ...assets].map((e) => '/' + e.path.replace(/^\//, '')).concat(SHELL);
const precached = new Set(precache);

sw.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(precache.map((p) => new Request(p, { cache: 'reload' })))),
  );
});

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => sw.clients.claim()),
  );
});

sw.addEventListener('fetch', (event) => {
  const route = routeRequest(event.request, sw.location.origin, precached);
  if (route === 'network') return;
  const key = route === 'shell' ? SHELL : new URL(event.request.url).pathname;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => (await cache.match(key)) ?? fetch(event.request)),
  );
});
