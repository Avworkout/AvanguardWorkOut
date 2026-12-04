const CACHE_NAME = 'avanguard-admin-v21';

const CORE_ASSETS = [
    './',
    './index.html',
    './manifest.json',
    './assets/logo.svg',
    './css/tokens.css',
    './css/layout.css',
    './css/components.css',
    './css/body-map.css',
    './css/calendar.css',
    './js/api.js',
    './js/archive.js',
    './js/auth.js',
    './js/body-map.js',
    './js/calendar.js',
    './js/card-effects.js',
    './js/dashboard.js',
    './js/exercises.js',
    './js/main.js',
    './js/plan-editor.js',
    './js/plan-pdf.js',
    './js/settings.js',
    './js/state.js',
    './data/exercises-base.json',
    './js/grain-mass.js',
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).catch(() => {})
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
    if (req.method !== 'GET' || req.url.includes('/api/') || req.url.includes('supabase.co')) {
        return;
    }

    const isLocal = req.url.startsWith(self.location.origin);
    if (!isLocal) return;

    // Network-First: prende sempre i file aggiornati da Vercel, fallback cache solo offline
    event.respondWith(
        fetch(req)
            .then((res) => {
                if (res && res.ok) {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
                }
                return res;
            })
            .catch(() => caches.match(req))
    );
});