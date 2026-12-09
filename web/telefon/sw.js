/* Czytnik MD na telefonie — service worker.
   1. Offline: pliki aplikacji z pamięci podręcznej (lista i wersja wpisywane przez narzedzia/aplikacja.py).
   2. api/...: zapytania strony czytnika przekazuje do strony (telefon.js), która czyta pliki telefonu.
   3. Udostępnij → Czytnik MD: przyjmuje plik albo tekst (share_target) i odkłada do „czytnik-skrzynka”.
   Copyright 2026 Daniel Baranowski, BudujemyAI. Licencja Apache 2.0. */
"use strict";
const WERSJA = "__WERSJA__";
const PLIKI = __PLIKI__;
const PAMIEC = "czytnik-aplikacja-" + WERSJA;
const BAZA = new URL("./", self.location).pathname; // np. /app/
const STRONA = BAZA.replace(/\/$/, "");              // /app — adres strony czytnika

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(PAMIEC).then((c) => c.addAll(PLIKI.map((p) => (p === "" ? STRONA : BAZA + p)))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("czytnik-aplikacja-") && k !== PAMIEC) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith(BAZA + "api/")) { e.respondWith(doStrony(e)); return; }
  if (url.pathname === BAZA + "udostepnij" && e.request.method === "POST") { e.respondWith(przyjmij(e.request)); return; }
  if (e.request.method !== "GET") return;
  if (e.request.mode === "navigate" && (url.pathname === STRONA || url.pathname === BAZA || url.pathname === BAZA + "index.html")) {
    e.respondWith(caches.match(STRONA, { cacheName: PAMIEC }).then((r) => r || fetch(e.request)));
    return;
  }
  if (url.pathname.startsWith(BAZA)) e.respondWith(caches.match(e.request, { cacheName: PAMIEC, ignoreSearch: true }).then((r) => r || fetch(e.request)));
});

async function klientDla(e) {
  const k = e.clientId ? await self.clients.get(e.clientId) : null;
  if (k) return k;
  const wszystkie = await self.clients.matchAll({ type: "window" });
  return wszystkie.find((c) => c.focused) || wszystkie[0] || null;
}

async function doStrony(e) {
  const klient = await klientDla(e);
  if (!klient) return Response.json({ blad: "czytnik nie jest otwarty" }, { status: 503 });
  const cialo = e.request.method === "POST" ? await e.request.text() : null;
  const odp = await new Promise((ok) => {
    const kanal = new MessageChannel();
    const czas = setTimeout(() => ok({ status: 504, typ: "application/json", cialo: JSON.stringify({ blad: "brak odpowiedzi" }) }), 30000);
    kanal.port1.onmessage = (m) => { clearTimeout(czas); ok(m.data); };
    klient.postMessage({ typ: "api", url: e.request.url, metoda: e.request.method, cialo }, [kanal.port2]);
  });
  const naglowki = Object.assign({ "Content-Type": odp.typ, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }, odp.naglowki || {});
  return new Response(e.request.method === "HEAD" ? null : odp.cialo, { status: odp.status, headers: naglowki });
}

async function przyjmij(zadanie) {
  try {
    const dane = await zadanie.formData();
    const skrzynka = await caches.open("czytnik-skrzynka");
    let n = 0;
    for (const plik of dane.getAll("pliki")) {
      if (!(plik instanceof File)) continue;
      await skrzynka.put(BAZA + "skrzynka/" + Date.now() + "-" + n++, new Response(plik, { headers: { "X-Nazwa": encodeURIComponent(plik.name) } }));
    }
    const tekst = String(dane.get("tekst") || "").trim();
    if (!n && tekst) {
      const tytul = String(dane.get("tytul") || "").trim();
      await skrzynka.put(BAZA + "skrzynka/" + Date.now() + "-t", new Response(tekst, { headers: { "X-Nazwa": encodeURIComponent(tytul), "X-Rodzaj": "tekst" } }));
    }
  } catch (e) { /* strona pokaże zwykły widok */ }
  return Response.redirect(STRONA + "?skrzynka=1", 303);
}
