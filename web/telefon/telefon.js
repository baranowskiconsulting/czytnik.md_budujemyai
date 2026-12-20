/* Czytnik MD na telefonie (aplikacja instalowana z Chrome).
   Zastępuje serwer z komputera: service worker (sw.js) przechwytuje zapytania api/... strony czytnika
   i przekazuje je tutaj, a ten plik odpowiada z plików telefonu:
   - folder wybrany przez użytkownika (File System Access API) — jak vault na komputerze,
     dopowiedzenia w pliku <nazwa>.dopowiedzenia.json obok .md;
   - „Na telefonie” — kopie pojedynczych plików (z Dysku Google albo udostępnionych z innych aplikacji)
     w prywatnej pamięci aplikacji (OPFS), dopowiedzenia obok tych kopii.
   Logika jak w czytnik.py (wyszukiwanie obrazków, format dopowiedzeń, konflikt zapisu 409).
   Copyright 2026 Daniel Baranowski, BudujemyAI. Licencja Apache 2.0. */
"use strict";
(() => {
  const NA_TELEFONIE = "Na telefonie";
  const SUFIKS = ".dopowiedzenia.json";
  const OBRAZY = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;
  const POMIJANE = new Set(["node_modules", "__pycache__"]);
  const TYPY = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", bmp: "image/bmp", avif: "image/avif" };
  const MAKS_DOPOWIEDZEN = 60 * 1024 * 1024;
  const $ = (id) => document.getElementById(id);

  // ---------------------------------------------------------------- mała baza (uchwyt folderu)
  function baza() {
    return new Promise((ok, zle) => {
      const r = indexedDB.open("czytnik-md", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => ok(r.result);
      r.onerror = () => zle(r.error);
    });
  }
  async function kv(tryb, klucz, wartosc) {
    const db = await baza();
    return new Promise((ok, zle) => {
      const t = db.transaction("kv", tryb === "get" ? "readonly" : "readwrite").objectStore("kv");
      const r = tryb === "get" ? t.get(klucz) : tryb === "del" ? t.delete(klucz) : t.put(wartosc, klucz);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => zle(r.error);
    });
  }

  // ---------------------------------------------------------------- stan
  const Z = { folder: null, dostep: "brak", opfs: null, indeks: null, czas: 0 };

  async function przygotuj() {
    Z.korzen = await navigator.storage.getDirectory();
    Z.opfs = await Z.korzen.getDirectoryHandle("na-telefonie", { create: true });
    try { Z.folder = (await kv("get", "folder")) || null; } catch (e) { Z.folder = null; }
    if (Z.folder) {
      try { Z.dostep = (await Z.folder.queryPermission({ mode: "readwrite" })) === "granted" ? "ok" : "prosba"; }
      catch (e) { Z.dostep = "prosba"; }
    }
    try { if (navigator.storage.persist) await navigator.storage.persist(); } catch (e) { /* nic */ }
  }

  // ---------------------------------------------------------------- indeks plików
  // sciezka → { plik: FileSystemFileHandle, rodzic: FileSystemDirectoryHandle }
  async function skanuj(folder, przedrostek, wynik) {
    for await (const [nazwa, uchwyt] of folder.entries()) {
      if (nazwa.startsWith(".") || POMIJANE.has(nazwa)) continue;
      const sciezka = przedrostek + nazwa;
      if (uchwyt.kind === "directory") await skanuj(uchwyt, sciezka + "/", wynik);
      else if (/\.md$/i.test(nazwa) || OBRAZY.test(nazwa)) wynik.set(sciezka, { plik: uchwyt, rodzic: folder });
    }
  }

  async function indeks(odswiez) {
    if (!odswiez && Z.indeks && Date.now() - Z.czas < 30000) return Z.indeks;
    const wynik = new Map();
    if (Z.folder && Z.dostep === "ok") {
      try { await skanuj(Z.folder, "", wynik); } catch (e) { Z.dostep = "prosba"; }
    }
    for await (const [nazwa, uchwyt] of Z.opfs.entries()) {
      if (uchwyt.kind === "file" && /\.md$/i.test(nazwa)) wynik.set(NA_TELEFONIE + "/" + nazwa, { plik: uchwyt, rodzic: Z.opfs });
    }
    Z.indeks = wynik;
    Z.czas = Date.now();
    return wynik;
  }

  async function znajdzMd(sciezka) {
    if (!sciezka || !/\.md$/i.test(sciezka)) throw blad(400, "to nie jest plik .md");
    let w = (await indeks(false)).get(sciezka);
    if (!w) w = (await indeks(true)).get(sciezka);
    if (!w) throw blad(Z.dostep === "prosba" && !sciezka.startsWith(NA_TELEFONIE + "/") ? 403 : 404,
      Z.dostep === "prosba" ? "brak dostępu do folderu — stuknij „Wznów dostęp”" : "nie ma takiego pliku");
    return w;
  }

  const nazwaDopowiedzen = (md) => md.name.replace(/\.md$/i, "") + SUFIKS;
  async function plikDopowiedzen(w) {
    try { return await w.rodzic.getFileHandle(nazwaDopowiedzen(w.plik)); }
    catch (e) { if (e.name === "NotFoundError" || e.name === "TypeError") return null; throw e; }
  }

  function blad(status, tekst) { const e = new Error(tekst); e.status = status; return e; }
  const json = (dane, status) => ({ status: status || 200, typ: "application/json; charset=utf-8", cialo: JSON.stringify(dane) });
  const nazwaVaulta = () => (Z.folder && Z.dostep === "ok" ? Z.folder.name : NA_TELEFONIE);

  function sprawdzDopowiedzenia(d) {
    if (!d || typeof d !== "object" || !Array.isArray(d.dopowiedzenia)) throw blad(400, "zły format");
    for (const x of d.dopowiedzenia) if (!x || typeof x.id !== "string" || typeof x.tekst !== "string") throw blad(400, "zły wpis");
    return d;
  }

  async function znajdzZasob(nazwa, obok) {
    nazwa = String(nazwa || "").trim().replace(/\\/g, "/");
    if (!nazwa || nazwa.includes("\0") || /^([a-z]:|\/)/i.test(nazwa)) throw blad(400, "zła nazwa");
    if (!OBRAZY.test(nazwa)) throw blad(400, "to nie obrazek");
    const ind = await indeks(false);
    const normalizuj = (s) => { const w = []; for (const c of s.split("/")) { if (c === "..") { if (!w.length) return null; w.pop(); } else if (c && c !== ".") w.push(c); } return w.join("/"); };
    const kandydaci = [];
    if (obok && obok.includes("/")) kandydaci.push(normalizuj(obok.slice(0, obok.lastIndexOf("/") + 1) + nazwa));
    kandydaci.push(normalizuj(nazwa));
    for (const k of kandydaci) if (k && ind.has(k)) return ind.get(k).plik;
    const krotka = nazwa.split("/").pop().toLowerCase();
    for (const [s, w] of ind) if (s.split("/").pop().toLowerCase() === krotka) return w.plik;
    throw blad(404, "nie znaleziono");
  }

  // Kopia pliku .md przed zapisem poprawki akapitu: pamięć aplikacji, folder „kopie”, najwyżej ILE_KOPII na plik.
  const ILE_KOPII = 20;
  async function kopiaZapasowa(sciezka, dane) {
    const kopie = await Z.korzen.getDirectoryHandle("kopie", { create: true });
    const przedrostek = sciezka.replace(/[\\/:*?"<>|]/g, "_") + ".";
    const czas = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 19);
    const cel = await kopie.getFileHandle(przedrostek + czas + ".md", { create: true });
    const zapis = await cel.createWritable();
    await zapis.write(dane);
    await zapis.close();
    const nazwy = [];
    for await (const [nazwa] of kopie.entries()) if (nazwa.startsWith(przedrostek)) nazwy.push(nazwa);
    nazwy.sort();
    for (const stara of nazwy.slice(0, -ILE_KOPII)) await kopie.removeEntry(stara).catch(() => {});
  }

  // ---------------------------------------------------------------- api (to samo co czytnik.py)
  async function obsluz(z) {
    const url = new URL(z.url);
    const p = Object.fromEntries(url.searchParams);
    const sciezka = url.pathname.slice(url.pathname.indexOf("/api/") + 1);
    if (z.metoda === "GET" || z.metoda === "HEAD") {
      if (sciezka === "api/ping") return json({ app: "Czytnik MD", vault: nazwaVaulta() });
      if (sciezka === "api/drzewo") {
        const ind = await indeks(!!p.odswiez);
        const pliki = [...ind.keys()].filter((s) => /\.md$/i.test(s)).sort((a, b) => a.localeCompare(b, "pl", { sensitivity: "base" }));
        return json({ vault: nazwaVaulta(), pliki });
      }
      if (sciezka === "api/plik") {
        const w = await znajdzMd(p.sciezka);
        const f = await w.plik.getFile();
        const tekst = (await f.text()).replace(/^﻿/, "");
        return json({ tekst, mtime: f.lastModified, nazwa: f.name.replace(/\.md$/i, ""), sciezka: p.sciezka, wVaulcie: true, czesci: p.sciezka.split("/") });
      }
      if (sciezka === "api/stan") {
        const w = await znajdzMd(p.sciezka);
        const dp = await plikDopowiedzen(w);
        return json({ mtime: (await w.plik.getFile()).lastModified, mtimeDopowiedzen: dp ? (await dp.getFile()).lastModified : null });
      }
      if (sciezka === "api/dopowiedzenia") {
        const w = await znajdzMd(p.sciezka);
        const dp = await plikDopowiedzen(w);
        if (!dp) return json({ wersja: 1, dopowiedzenia: [], mtime: null });
        const f = await dp.getFile();
        const dane = JSON.parse(await f.text());
        dane.mtime = f.lastModified;
        return json(dane);
      }
      if (sciezka === "api/ulubione") {
        // ulubione na telefonie: plik w pamięci aplikacji; ścieżki jak w liście plików (folder / „Na telefonie”)
        let dane = { elementy: [] };
        try { dane = JSON.parse(await (await (await Z.korzen.getFileHandle("ulubione.json")).getFile()).text()); } catch (e) { /* jeszcze nie ma */ }
        const ind = await indeks(false);
        const widok = (x) => ({ typ: "plik", sciezka: x.sciezka, nazwa: x.sciezka.split("/").pop().replace(/\.md$/i, ""), istnieje: ind.has(x.sciezka) });
        const elementy = (dane.elementy || []).map((e) => (e.typ === "folder" ? Object.assign({}, e, { elementy: (e.elementy || []).map(widok) }) : widok(e)));
        return json({ wersja: 1, elementy });
      }
      if (sciezka === "api/zasob") {
        const plik = await (await znajdzZasob(p.nazwa, p.obok || "")).getFile();
        const roz = plik.name.split(".").pop().toLowerCase();
        return { status: 200, typ: TYPY[roz] || "application/octet-stream", cialo: plik, naglowki: roz === "svg" ? { "Content-Security-Policy": "script-src 'none'" } : {} };
      }
    }
    if (z.metoda === "POST" && sciezka === "api/dopowiedzenia") {
      if ((z.cialo || "").length > MAKS_DOPOWIEDZEN) throw blad(413, "za duże (limit 60 MB)");
      const w = await znajdzMd(p.sciezka);
      const dane = sprawdzDopowiedzenia(JSON.parse(z.cialo || "{}"));
      const dp = await plikDopowiedzen(w);
      const oczekiwany = dane.mtime === undefined ? null : dane.mtime;
      delete dane.mtime;
      const obecny = dp ? (await dp.getFile()).lastModified : null;
      if (oczekiwany !== obecny && !p.wymus) return json({ blad: "plik dopowiedzeń zmienił się w międzyczasie", konflikt: true }, 409);
      if (!dane.dopowiedzenia.length) {
        if (dp) await w.rodzic.removeEntry(dp.name);
        return json({ ok: true, mtime: null });
      }
      dane.wersja = 1;
      dane.plik = w.plik.name;
      const cel = dp || (await w.rodzic.getFileHandle(nazwaDopowiedzen(w.plik), { create: true }));
      const zapis = await cel.createWritable(); // zapis do kopii roboczej, podmiana przy close()
      await zapis.write(JSON.stringify(dane, null, 1));
      await zapis.close();
      return json({ ok: true, mtime: (await cel.getFile()).lastModified });
    }
    if (z.metoda === "POST" && sciezka === "api/plik") {
      // poprawka akapitu: cały nowy tekst pliku, tylko gdy plik nie zmienił się w międzyczasie
      const w = await znajdzMd(p.sciezka);
      const dane = JSON.parse(z.cialo || "{}");
      if (typeof dane.tekst !== "string") throw blad(400, "brak treści");
      const f = await w.plik.getFile();
      if (dane.mtime !== f.lastModified) return json({ blad: "plik zmienił się w międzyczasie", konflikt: true, mtime: f.lastModified }, 409);
      const stare = new Uint8Array(await f.arrayBuffer());
      await kopiaZapasowa(p.sciezka, stare);
      const bom = stare[0] === 0xef && stare[1] === 0xbb && stare[2] === 0xbf ? "\ufeff" : "";
      const zapis = await w.plik.createWritable();
      await zapis.write(bom + dane.tekst);
      await zapis.close();
      // plik „Na telefonie” to kopia z Dysku Google albo z Udostępnij: oryginał zostaje bez zmian
      return json({ ok: true, mtime: (await w.plik.getFile()).lastModified, kopia: w.rodzic === Z.opfs });
    }
    if (z.metoda === "POST" && sciezka === "api/ulubione") {
      const dane = JSON.parse(z.cialo || "{}");
      if (!Array.isArray(dane.elementy)) throw blad(400, "zły format");
      const plik = (x) => { if (!x || x.typ !== "plik" || typeof x.sciezka !== "string" || !/\.md$/i.test(x.sciezka)) throw blad(400, "zły wpis"); return { typ: "plik", sciezka: x.sciezka }; };
      const elementy = dane.elementy.map((e) => (e && e.typ === "folder"
        ? { typ: "folder", id: String(e.id), nazwa: String(e.nazwa || "Folder").trim().slice(0, 120) || "Folder", elementy: (e.elementy || []).map(plik) }
        : plik(e)));
      const cel = await Z.korzen.getFileHandle("ulubione.json", { create: true });
      const zapis = await cel.createWritable();
      await zapis.write(JSON.stringify({ wersja: 1, elementy }));
      await zapis.close();
      return json({ ok: true });
    }
    if (z.metoda === "POST" && sciezka === "api/zapisz-jako") {
      // nowy .md z dopowiedzeniami: w folderze obok źródła; plik „Na telefonie” → kopia tutaj + Pobrane (robi strona)
      const dane = JSON.parse(z.cialo || "{}");
      if (typeof dane.tresc !== "string") throw blad(400, "brak treści");
      const w = await znajdzMd(String(dane.obok || ""));
      const nazwa = bezpiecznaNazwa(dane.nazwa);
      if (nazwa.toLowerCase() === w.plik.name.toLowerCase()) throw blad(400, "nie można nadpisać pliku źródłowego — wybierz inną nazwę");
      const folder = dane.obok.includes("/") ? dane.obok.slice(0, dane.obok.lastIndexOf("/") + 1) : "";
      let istnieje = true;
      try { await w.rodzic.getFileHandle(nazwa); } catch (e) { istnieje = false; }
      const naTelefonie = w.rodzic === Z.opfs;
      if (istnieje && !p.nadpisz && !naTelefonie) return json({ blad: "plik już jest", istnieje: true }, 409);
      const cel = await w.rodzic.getFileHandle(nazwa, { create: true });
      const zapis = await cel.createWritable();
      await zapis.write(dane.tresc);
      await zapis.close();
      Z.indeks = null;
      return json({ ok: true, plik: folder + nazwa, wVaulcie: true, pobierz: naTelefonie });
    }
    throw blad(404, "nie znaleziono");
  }

  // Zapytania od service workera: { url, metoda, cialo } + port do odpowiedzi.
  function sluchaj() {
    navigator.serviceWorker.addEventListener("message", async (e) => {
      const port = e.ports && e.ports[0];
      if (!port || !e.data || e.data.typ !== "api") return;
      let odp;
      try { odp = await obsluz(e.data); }
      catch (b) {
        const status = b.status || (b.name === "NotAllowedError" || b.name === "SecurityError" ? 403 : b instanceof SyntaxError ? 400 : 500);
        if (status === 403 && Z.folder) { Z.dostep = "prosba"; pokazProsbe(); }
        odp = json({ blad: b.message || String(b) }, status);
      }
      port.postMessage(odp);
    });
    navigator.serviceWorker.startMessages();
  }

  // ---------------------------------------------------------------- pliki udostępnione i otwierane pojedynczo
  function bezpiecznaNazwa(n) {
    n = String(n || "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!n) n = "Udostępniony tekst " + new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", ".");
    return /\.md$/i.test(n) ? n : n.replace(/\.(markdown|txt)$/i, "") + ".md";
  }

  async function zapiszNaTelefonie(nazwa, tekst) {
    const n = bezpiecznaNazwa(nazwa);
    const uchwyt = await Z.opfs.getFileHandle(n, { create: true });
    const stary = await (await uchwyt.getFile()).text();
    if (stary !== tekst) { const z = await uchwyt.createWritable(); await z.write(tekst); await z.close(); }
    Z.indeks = null;
    return NA_TELEFONIE + "/" + n;
  }

  // sw.js odkłada udostępnione pliki do pamięci podręcznej „czytnik-skrzynka”; tu trafiają do „Na telefonie”.
  async function przyjmijSkrzynke() {
    if (!("caches" in window)) return null;
    const skrzynka = await caches.open("czytnik-skrzynka");
    let ostatni = null;
    for (const z of await skrzynka.keys()) {
      const r = await skrzynka.match(z);
      try {
        const nazwa = decodeURIComponent(r.headers.get("X-Nazwa") || "");
        if (/\.(md|markdown|txt)$/i.test(nazwa) || r.headers.get("X-Rodzaj") === "tekst") ostatni = await zapiszNaTelefonie(nazwa, await r.text());
      } catch (e) { /* pomiń uszkodzony wpis */ }
      await skrzynka.delete(z);
    }
    return ostatni;
  }

  function otworzSciezke(sciezka) {
    location.hash = "p=" + encodeURIComponent(sciezka).replace(/%2F/g, "/");
    location.reload();
  }

  async function wybierzPlik() {
    const wej = document.createElement("input");
    wej.type = "file"; // bez filtra typów: Android często nie zna typu .md
    wej.addEventListener("change", async () => {
      const f = wej.files && wej.files[0];
      if (!f) return;
      if (!/\.(md|markdown|txt)$/i.test(f.name)) { komunikat("To nie jest plik .md: " + f.name); return; }
      try { otworzSciezke(await zapiszNaTelefonie(f.name, (await f.text()).replace(/^﻿/, ""))); }
      catch (e) { komunikat("Nie udało się otworzyć pliku: " + e.message); }
    });
    wej.click();
  }

  async function wybierzFolder() {
    try {
      const h = await window.showDirectoryPicker({ id: "vault", mode: "readwrite" });
      await kv("put", "folder", h);
      history.replaceState(null, "", location.pathname);
      location.reload();
    } catch (e) { if (e.name !== "AbortError") komunikat("Nie udało się otworzyć folderu: " + e.message); }
  }

  async function wznowDostep() {
    try {
      if ((await Z.folder.requestPermission({ mode: "readwrite" })) === "granted") location.reload();
      else komunikat("Bez dostępu do folderu widać tylko pliki „Na telefonie”.");
    } catch (e) { komunikat("Folder jest niedostępny — wybierz go ponownie."); }
  }

  async function zapomnijFolder() {
    if (!confirm("Zapomnieć folder „" + Z.folder.name + "”? Pliki i dopowiedzenia w nim zostają nietknięte.")) return;
    await kv("del", "folder");
    history.replaceState(null, "", location.pathname);
    location.reload();
  }

  async function pobierzDopowiedzenia() {
    const p = new URLSearchParams(location.hash.slice(1)).get("p");
    if (!p) { komunikat("Najpierw otwórz plik."); return; }
    try {
      const r = await fetch("api/dopowiedzenia?sciezka=" + encodeURIComponent(p));
      const d = await r.json();
      if (!r.ok) throw new Error(d.blad || r.status);
      if (!d.dopowiedzenia || !d.dopowiedzenia.length) { komunikat("Ten plik nie ma dopowiedzeń."); return; }
      delete d.mtime;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 1)], { type: "application/json" }));
      a.download = p.split("/").pop().replace(/\.md$/i, "") + SUFIKS;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      komunikat("Zapisano do Pobranych. Połóż plik obok .md na komputerze.");
    } catch (e) { komunikat("Nie udało się zapisać: " + e.message); }
  }

  // ---------------------------------------------------------------- interfejs
  function komunikat(tekst) {
    const t = $("toast");
    if (!t) { alert(tekst); return; }
    t.textContent = tekst;
    t.classList.remove("blad");
    t.classList.add("widoczny");
    clearTimeout(komunikat.czas);
    komunikat.czas = setTimeout(() => t.classList.remove("widoczny"), 3500);
  }

  const maFolder = () => "showDirectoryPicker" in window;

  function przycisk(tekst, opis, akcja, glowny) {
    const b = document.createElement("button");
    b.className = "przycisk" + (glowny ? " glowny" : "");
    b.innerHTML = "<b></b><span></span>";
    b.querySelector("b").textContent = tekst;
    b.querySelector("span").textContent = opis || "";
    b.addEventListener("click", (e) => { e.stopPropagation(); akcja(); });
    return b;
  }

  function opcjeOtwierania(cel) {
    cel.innerHTML = "";
    if (Z.folder && Z.dostep === "prosba") cel.appendChild(przycisk("Wznów dostęp do folderu", "„" + Z.folder.name + "” — Android pyta raz po uruchomieniu", wznowDostep, true));
    if (maFolder()) cel.appendChild(przycisk(Z.folder ? "Zmień folder" : "Otwórz folder z notatkami", Z.folder ? "Teraz: „" + Z.folder.name + "”" : "np. vault Obsidiana w pamięci telefonu — lista plików i dopowiedzenia obok plików", wybierzFolder, !Z.folder));
    cel.appendChild(przycisk("Otwórz plik", "np. z Dysku Google — kopia trafi do „Na telefonie”", wybierzPlik, !maFolder() && !Z.folder));
    if (!maFolder()) {
      const n = document.createElement("p");
      n.className = "podp";
      n.textContent = "Ta przeglądarka nie pozwala wybrać całego folderu. Otwieraj pliki pojedynczo albo zaktualizuj Chrome.";
      cel.appendChild(n);
    }
    if (Z.folder && maFolder()) cel.appendChild(przycisk("Zapomnij folder", "", zapomnijFolder));
  }

  function zbudujOkno() {
    const o = document.createElement("div");
    o.className = "okienko otwieranie";
    o.id = "okno-otworz";
    o.hidden = true;
    o.innerHTML = "<h3>Otwórz</h3><div class=\"opcje\"></div><p class=\"podp\">Pliki z innych aplikacji otworzysz też przez Udostępnij → Czytnik MD.</p>";
    document.body.appendChild(o);
    return o;
  }

  function otworz() {
    const o = $("okno-otworz") || zbudujOkno();
    for (const x of document.querySelectorAll(".okienko")) if (x !== o) x.hidden = true;
    if (o.hidden) opcjeOtwierania(o.querySelector(".opcje"));
    o.hidden = !o.hidden;
  }

  function pokazProsbe() {
    if (!Z.folder || Z.dostep !== "prosba" || $("prosba-dostepu")) return;
    const b = document.createElement("button");
    b.id = "prosba-dostepu";
    b.className = "prosba-dostepu";
    b.textContent = "Stuknij, aby wznowić dostęp do folderu „" + Z.folder.name + "”";
    b.addEventListener("click", (e) => { e.stopPropagation(); wznowDostep(); });
    document.body.appendChild(b);
  }

  // ekran powitalny zamiast „Wybierz plik z listy po prawej”
  function powitanie() {
    const pusto = document.querySelector("#tresc .pusto");
    if (!pusto) return;
    const el = document.createElement("div");
    el.className = "powitanie";
    el.innerHTML = "<h2>Czytnik MD</h2><p>Otwórz folder z plikami .md albo pojedynczy plik. Dopowiedzenia zostają w telefonie, nic nie jest wysyłane.</p><div class=\"opcje\"></div>";
    opcjeOtwierania(el.querySelector(".opcje"));
    pusto.replaceWith(el);
  }

  function dodajDoUstawien() {
    const u = $("okno-ustawienia");
    if (!u) return;
    const w = document.createElement("div");
    w.className = "wiersz";
    w.innerHTML = "<span>Dopowiedzenia tego pliku</span>";
    const b = document.createElement("button");
    b.className = "przycisk";
    b.textContent = "Zapisz do pliku";
    b.title = "Pobiera <nazwa>.dopowiedzenia.json — połóż go obok .md na komputerze";
    b.addEventListener("click", (e) => { e.stopPropagation(); pobierzDopowiedzenia(); });
    w.appendChild(b);
    u.appendChild(w);
  }

  // ekran nie gaśnie, gdy tekst się przewija
  function blokadaEkranu() {
    if (!("wakeLock" in navigator)) return;
    let blokada = null;
    const ustaw = async () => {
      const gra = document.body.classList.contains("gra") && document.visibilityState === "visible";
      if (gra && !blokada) { try { blokada = await navigator.wakeLock.request("screen"); blokada.addEventListener("release", () => { blokada = null; }); } catch (e) { blokada = null; } }
      else if (!gra && blokada) { blokada.release().catch(() => {}); blokada = null; }
    };
    new MutationObserver(ustaw).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    document.addEventListener("visibilitychange", ustaw);
  }

  // instalacja z Chrome: własny przycisk, gdy Chrome na to pozwala
  let zaproszenie = null;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    zaproszenie = e;
    if ($("btn-zainstaluj")) $("btn-zainstaluj").hidden = false;
  });
  window.addEventListener("appinstalled", () => { zaproszenie = null; if ($("btn-zainstaluj")) $("btn-zainstaluj").hidden = true; komunikat("Czytnik MD jest na ekranie telefonu."); });

  function przyciskInstalacji() {
    const b = document.createElement("button");
    b.id = "btn-zainstaluj";
    b.className = "zainstaluj";
    b.textContent = "Zainstaluj";
    b.title = "Dodaj Czytnik MD do aplikacji na telefonie";
    b.hidden = !zaproszenie;
    b.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (!zaproszenie) return;
      zaproszenie.prompt();
      await zaproszenie.userChoice.catch(() => {});
      zaproszenie = null;
      b.hidden = true;
    });
    const n = document.querySelector(".narzedzia");
    if (n) n.prepend(b);
  }

  function wczytajSkrypt(src) {
    return new Promise((ok, zle) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => zle(new Error(src)); document.body.appendChild(s); });
  }

  // ---------------------------------------------------------------- start
  async function start() {
    if (!("serviceWorker" in navigator) || !navigator.storage || !navigator.storage.getDirectory) {
      document.querySelector("#tresc .pusto").textContent = "Ta przeglądarka nie obsługuje Czytnika MD. Otwórz tę stronę w Chrome na Androidzie.";
      return;
    }
    await navigator.serviceWorker.register("sw.js", { scope: document.querySelector("base") ? new URL(".", document.baseURI).pathname.replace(/\/$/, "") : "./" });
    if (!navigator.serviceWorker.controller) {
      await new Promise((ok) => navigator.serviceWorker.addEventListener("controllerchange", ok, { once: true }));
    }
    await przygotuj();
    sluchaj();
    const udostepniony = await przyjmijSkrzynke().catch(() => null);
    if (new URLSearchParams(location.search).has("skrzynka")) {
      history.replaceState(null, "", location.pathname + (udostepniony ? "#p=" + encodeURIComponent(udostepniony).replace(/%2F/g, "/") : location.hash));
    }
    window.CzytnikTelefon = { otworz };
    $("btn-otworz").title = "Otwórz folder albo plik";
    $("btn-pomoc").title = "Jak używać";
    przyciskInstalacji();
    dodajDoUstawien();
    blokadaEkranu();
    await wczytajSkrypt("vendor/markdown-it.min.js");
    await wczytajSkrypt("czytnik.js");
    powitanie();
    pokazProsbe();
  }

  start().catch((e) => {
    const p = document.querySelector("#tresc .pusto");
    if (p) p.textContent = "Nie udało się uruchomić czytnika: " + e.message;
  });
})();
