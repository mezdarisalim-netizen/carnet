"use strict";
const CACHE = "carnet-cloud-v21";
const FILES = ["./", "index.html", "app.js", "lock.js", "supabase.js", "config.js", "cloud.js", "push.js", "boot.js", "manifest.webmanifest", "icon-180.png", "logo.png", "icon-512.png"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith("carnet-") && key !== CACHE).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== location.origin) return;
  event.respondWith(fetch(event.request)
    .then(response => {
      if (response.ok) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE).then(cache => cache.put(event.request, copy)));
      }
      return response;
    })
    .catch(() => caches.match(event.request, { ignoreSearch: true }).then(hit => hit ?? caches.match("index.html"))));
});

self.addEventListener("push", event => {
  const data = event.data?.json() ?? {};
  event.waitUntil(self.registration.showNotification(data.title ?? "Carnet Maison", {
    body: data.body ?? "", tag: data.tag, icon: "icon-180.png"
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: "window" })
    .then(windows => windows[0]?.focus() ?? self.clients.openWindow("./")));
});
