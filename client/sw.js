// Service Worker v30 — Avanguard Client Modulare (CSS + ES Modules)
const CACHE_NAME = 'avanguard-client-v36';


const CORE_ASSETS = [
    './',
    './index.html',
    './manifest.json',
    './assets/logo.png',
    './assets/logo-192.png',
    './assets/splash-skinny.png',
    './css/tokens.css',
    './css/base.css',
    './css/workout.css',
    './css/views.css',
    './css/backgrounds.css',
    './js/config.js',
    './js/state.js',
    './js/sync.js',
    './js/parser.js',
    './js/timer.js',
    './js/workout.js',
    './js/weight.js',
    './js/report.js',
    './js/import-ai.js',
    './js/pdfexp.js',
    './js/ui.js',
    './js/main.js',
];

const CDN_ASSETS = [
    'https://cdn.tailwindcss.com',
    'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
];

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME).then(async cache => {
            await cache.addAll(CORE_ASSETS);
            await Promise.allSettled(
                CDN_ASSETS.map(async url => {
                    const res = await fetch(new Request(url, { mode: 'no-cors' }));
                    if (res) await cache.put(url, res);
                })
            );
        })
    );
    self.skipWaiting();
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(keys =>
            Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
        )
    );
    self.clients.claim();
});

self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.url.includes('/api/') || req.url.includes('supabase.co') || req.method !== 'GET') return;

    const isLocal = req.url.startsWith(self.location.origin);

    if (isLocal) {
        event.respondWith(
            caches.open(CACHE_NAME).then(cache =>
                cache.match(req).then(cached => {
                    const networkFetch = fetch(req).then(res => {
                        if (res && res.ok) cache.put(req, res.clone());
                        return res;
                    }).catch(() => cached);
                    return cached || networkFetch;
                })
            )
        );
    } else {
        event.respondWith(
            caches.match(req).then(cached => cached || fetch(req).then(res => {
                if (res && (res.ok || res.type === 'opaque')) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then(c => c.put(req, copy));
                }
                return res;
            }))
        );
    }
});