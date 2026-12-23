const CACHE_NAME = 'avanguard-admin-v37';

const CORE_ASSETS = [
    './',
    './index.html',
    './manifest.json',
    './assets/logo.svg',
    './css/tokens.css',
    './js/muscle-heatmap.js',
    './css/layout.css',
    './css/components.css',
    './css/body-map.css',
    './css/calendar.css',
    './css/mobile.css',
    './js/api.js',
    './js/archive.js',
    './js/auth.js',
    './js/block-notes.js',
    './js/carry-over.js',
    './js/body-map.js',
    './js/calendar.js',
    './js/calendar/utils.js',
    './js/calendar/store.js',
    './js/calendar/mini-calendar.js',
    './js/calendar/sidebar.js',
    './js/calendar/time-grid.js',
    './js/calendar/modals.js',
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

    event.respondWith(
        caches.open(CACHE_NAME).then((cache) =>
            cache.match(req).then((cached) => {
                const networkFetch = fetch(req)
                    .then((res) => {
                        if (res && res.ok) cache.put(req, res.clone());
                        return res;
                    })
                    .catch(() => cached);
                return cached || networkFetch;
            })
        )
    );
});