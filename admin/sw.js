// Service Worker v2 — Avanguard PT Admin PWA (resiliente su preview + cache body assets)
const CACHE_NAME = 'avanguard-admin-v2';

const CORE_ASSETS = [
    './',
    './index.html',
    './manifest.json',
    './assets/body-front.jpg',
    './assets/body-back.jpg',
    './data/exercises-base.json',
    './css/tokens.css',
    './css/layout.css',
    './css/components.css',
    './css/body-map.css',
    './css/calendar.css',
    './js/api.js',
    './js/state.js',
    './js/auth.js',
    './js/body-map.js',
    './js/exercises.js',
    './js/dashboard.js',
    './js/archive.js',
    './js/plan-editor.js',
    './js/plan-pdf.js',
    './js/calendar.js',
    './js/main.js',
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) =>
            Promise.allSettled(
                CORE_ASSETS.map((url) =>
                    fetch(url, { credentials: 'same-origin' })
                        .then((res) => (res.ok ? cache.put(url, res) : null))
                        .catch(() => null)
                )
            )
        )
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        )
    );
    self.clients.claim();
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.url.includes('/api/') || req.method !== 'GET') return;

    if (req.url.startsWith(self.location.origin)) {
        event.respondWith(
            caches.open(CACHE_NAME).then((cache) =>
                cache.match(req).then((cached) => {
                    const network = fetch(req)
                        .then((res) => {
                            if (res && res.ok) cache.put(req, res.clone());
                            return res;
                        })
                        .catch(() => cached);
                    return cached || network;
                })
            )
        );
    }
});