// Zart Compressor — guarda o site e o motor de compressão para abrir rápido e funcionar offline.
// Só guarda arquivos do próprio site e do motor ffmpeg (versões fixas, com hash conferido no app).
// Nenhum vídeo passa por aqui: os vídeos ficam só na memória da página.
const VERSION = 'zc-v2';
const SHELL = [
  './', 'index.html', 'app.js', 'manifest.json',
  'privacidade.html', 'termos.html', 'reembolso.html',
  'assets/js/consent.js', 'assets/css/legal.css',
  'assets/img/zart-logo.png', 'assets/img/favicon.png', 'assets/img/zart-icone-192.png', 'assets/img/zart-icone-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const cacheFirst = req => caches.open(VERSION).then(async c => {
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) c.put(req, res.clone());
  return res;
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Motor ffmpeg (pasta vendor/ ou CDN com versão fixa): nunca muda, então cache primeiro.
  if ((url.origin === location.origin && url.pathname.includes('/vendor/')) ||
      (url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith('/npm/@ffmpeg/'))) {
    e.respondWith(cacheFirst(req));
    return;
  }

  // Páginas e arquivos do próprio site: rede primeiro (pega atualização), cache se estiver offline.
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(req)
        .then(res => {
          if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
          return res;
        })
        .catch(() => caches.match(req).then(r => r || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
    );
  }
});
