const SHELL = 'marquee-shell-v5';
const FONT = 'marquee-fonts';
const FILES = ['./', 'style.css', 'app.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('marquee-') && k !== SHELL && k !== FONT).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// キャッシュを即返しつつ裏で更新する（更新は次回起動時に反映）
async function swr(e, name, key) {
  const c = await caches.open(name);
  const hit = await c.match(key, { ignoreSearch: name === SHELL });
  const net = fetch(e.request).then(async r => { if (r.ok) await c.put(key, r.clone()); return r; });
  if (!hit) return net;
  e.waitUntil(net.catch(() => {}));
  return hit;
}
async function cacheFirst(e) {
  const c = await caches.open(FONT);
  const hit = await c.match(e.request.url);
  if (hit) return hit;
  const r = await fetch(e.request);
  if (r.ok) e.waitUntil(c.put(e.request.url, r.clone()));
  return r;
}
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (u.href.startsWith(new URL('docs/', self.registration.scope).href)) return; // README用の画像と動画はアプリの対象外
  if (u.host === 'fonts.gstatic.com') e.respondWith(cacheFirst(e));
  else if (u.host === 'fonts.googleapis.com') e.respondWith(swr(e, FONT, e.request.url));
  else if (u.origin === location.origin) e.respondWith(swr(e, SHELL, e.request.mode === 'navigate' ? './' : e.request));
});
