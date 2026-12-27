// Trifena: guarda o app no aparelho para ele abrir sem internet.
// A versão abaixo muda a cada versão nova do Trifena; o iPhone percebe a mudança, baixa a versão
// nova em segundo plano e ela passa a abrir na próxima vez.
const VERSAO = '5.5.0-26532b88462d';
const CACHE = `tena-${VERSAO}`;
const ARQUIVOS = ['./', './manifest.webmanifest', './icones/icone-180.png', './icones/icone-192.png', './icones/icone-512.png', './icones/icone-512-maskable.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(ARQUIVOS.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n.startsWith('tena-') && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

// Primeiro o que está guardado (abre na hora, com ou sem internet); a rede só para o que faltar.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    (async () => {
      const c = await caches.open(CACHE);
      const pagina = req.mode === 'navigate' || new URL(req.url).pathname.endsWith('/index.html');
      const guardado = pagina ? await c.match('./') : await c.match(req, { ignoreSearch: true });
      if (guardado) return guardado;
      try {
        return await fetch(req);
      } catch {
        return (pagina && (await c.match('./'))) || Response.error();
      }
    })(),
  );
});
