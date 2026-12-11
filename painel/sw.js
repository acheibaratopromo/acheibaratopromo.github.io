// Guarda a tela do painel para abrir rápido (e sem internet). Chamadas ao GitHub nunca são guardadas.
const CACHE = "painel-v10";
const ARQUIVOS = ["./", "index.html", "app.js?v=10", "app.css?v=10", "manifest.json", "icone-192.png?v=10", "icone-512.png?v=10"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARQUIVOS)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // rede primeiro (pega versão nova), cache se estiver sem internet
  e.respondWith(
    fetch(e.request, { cache: "no-store" })
      .then((r) => { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
