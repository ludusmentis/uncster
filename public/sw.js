// Minimal service worker for WebAPK installability (Android Chrome requires a fetch handler).
// Intentionally passthrough only: no response interception, no caching.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Empty fetch listener — required for installability, intercepts nothing.
self.addEventListener('fetch', () => {});