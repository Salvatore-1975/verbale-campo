/* Copia locale dei file dell'app: dopo la prima apertura funziona anche senza rete.
 * Cambiare VERSIONE a ogni aggiornamento dei file, così i tablet scaricano la nuova copia. */
const VERSIONE = 'verbale-campo-1';
const FILE = ['./', './index.html', './app.css', './app.js', './vendor/jspdf.umd.min.js', './manifest.webmanifest', './icona.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSIONE).then(c => c.addAll(FILE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== VERSIONE).map(x => caches.delete(x))))
    .then(() => self.clients.claim()));
});
/* Prima la rete (per avere sempre l'ultima versione quando c'è copertura), poi la copia locale. */
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(r => {
    const copia = r.clone(); caches.open(VERSIONE).then(c => c.put(e.request, copia)); return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
