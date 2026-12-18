/* Contas de Casa - service worker v7
   Online: busca sempre a versão nova do GitHub. Offline: usa a última versão salva.
   Também recebe e mostra os lembretes (push). Não mexe nos seus dados. */
const CACHE = 'contas-casa-v7';
const ARQUIVOS = ['./', './index.html', './config.js', './manifest.json', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(ARQUIVOS.map(a => c.add(a).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (/googleapis\.com|firebaseio\.com|firebaseinstallations|identitytoolkit|securetoken|fcmregistrations/.test(url.host)) return;
  const libFirebase = url.host === 'www.gstatic.com' && url.pathname.includes('/firebasejs/');
  const libPdf = url.host === 'cdnjs.cloudflare.com' && url.pathname.includes('/pdf.js/');
  if (url.origin !== location.origin && !libFirebase && !libPdf) return;
  if (libFirebase || libPdf) {
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(resp => { if (resp.ok) { const cp = resp.clone(); caches.open(CACHE).then(c => c.put(req, cp)); } return resp; })));
    return;
  }
  if (url.pathname.endsWith('/sw.js')) return;
  e.respondWith(fetch(req).then(resp => {
    if (resp.ok) { const cp = resp.clone(); caches.open(CACHE).then(c => c.put(req, cp)); }
    return resp;
  }).catch(() => caches.match(req).then(r => r || caches.match('./index.html'))));
});

/* Lembretes enviados pelo GitHub Actions via Firebase Cloud Messaging */
self.addEventListener('push', e => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch (_) { p = { data: { body: e.data ? e.data.text() : '' } }; }
  const d = p.data || {}, n = p.notification || {};
  const titulo = d.title || n.title || 'Contas de Casa';
  e.waitUntil(self.registration.showNotification(titulo, {
    body: d.body || n.body || 'Você tem vencimentos próximos.',
    icon: './icon-192.png', badge: './icon-192.png',
    tag: d.tag || 'lembrete-contas', renotify: true,
    data: { url: d.url || './' }
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const alvo = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    for (const w of ws) { if (w.url.startsWith(self.registration.scope) && 'focus' in w) return w.focus(); }
    return clients.openWindow(alvo);
  }));
});
