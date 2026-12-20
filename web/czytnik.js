/* Czytnik MD — logika interfejsu.
   Renderowanie Markdown w stylu Obsidiana, spis treści, drzewo plików, autoprzewijanie,
   dopowiedzenia z obrazkami zapisywane obok pliku (<nazwa>.dopowiedzenia.json).
   Copyright 2026 Daniel Baranowski, BudujemyAI. Licencja Apache 2.0. */
"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const q = encodeURIComponent;
  const LINIA_CZYTANIA = 0.33; // miejsce czytania: 1/3 wysokości okna
  // Telefon / tablet: panele wysuwane zamiast stałych kolumn (ten sam warunek co w czytnik.css).
  const TELEFON = window.matchMedia("(pointer: coarse) and (max-width: 1024px)");

  // ------------------------------------------------------------------ pamięć ustawień
  const LS = {
    get(k, d) { try { const v = localStorage.getItem("czytnik." + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("czytnik." + k, JSON.stringify(v)); } catch (e) { /* tryb prywatny */ } },
  };

  const S = {
    sciezka: null, dane: null, mtime: null,
    bloki: [], // {hash, tekst, el, szczelina}
    dop: { dopowiedzenia: [], obrazy: {}, mtime: null },
    pliki: [], vault: "",
    czeka: "",         // folder z notatkami, którego jeszcze nie widać (np. Dysk Google dopiero startuje)
    oczekiwany: null,  // {sciezka, naglowek, nowa}: plik do otwarcia, gdy pojawi się jego dysk
    bezListy: false,   // lista plików się nie wczytała — spróbujemy ponownie
    przywroc: false,   // ponowne otwarcie tego samego pliku ma wrócić do miejsca czytania
    edytor: null, czekaRender: false, slowa: 0,
  };

  // ------------------------------------------------------------------ pomocnicze
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const bezOgonkow = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l").replace(/Ł/g, "L").toLowerCase();
  const OBRAZY = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;

  function hash(s) { // FNV-1a 32 bit
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(16).padStart(8, "0");
  }

  async function api(sciezka, opcje) {
    let r;
    try { r = await fetch(sciezka, opcje); }
    catch (e) { // serwer w tle nie odpowiada (np. zniknął po uśpieniu laptopa): wznów go i zapytaj jeszcze raz
      if (!(await wznowSerwer(!!(opcje && opcje.wTle)))) throw new Error("czytnik nie odpowiada. Zamknij go i otwórz ponownie");
      r = await fetch(sciezka, opcje);
    }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.blad || "HTTP " + r.status); e.status = r.status; e.dane = j; throw e; }
    return j;
  }

  // Pliki podaje mały serwer w tle. Gdy zniknie, okno (CzytnikMD.exe) uruchamia go ponownie na wiadomość
  // „serwer”, a strona czeka, aż zacznie odpowiadać. Wszystkie zapytania czekają na jedno wznowienie.
  let wznawianie = null, wznowNieWczesniej = 0;
  const serwerOdpowiada = () => fetch("api/ping").then((r) => r.ok, () => false);

  function wznowSerwer(wTle) {
    if (window.CzytnikTelefon) return Promise.resolve(false); // telefon: pliki czyta sama strona
    if (wznawianie) return wznawianie;
    if (wTle && Date.now() < wznowNieWczesniej) return Promise.resolve(false);
    const proba = async () => {
      if (await serwerOdpowiada()) return true; // chwilowe zerwanie
      if (!wTle) toast("Łączę ponownie z plikami…");
      if (OKNO) OKNO.postMessage("serwer");
      const koniec = Date.now() + (OKNO ? 30000 : 4000);
      while (Date.now() < koniec) {
        await new Promise((ok) => setTimeout(ok, 400));
        if (await serwerOdpowiada()) return true;
      }
      wznowNieWczesniej = Date.now() + 300000; // samo z siebie próbuj najwyżej co 5 minut, kliknięcie zawsze próbuje
      return false;
    };
    wznawianie = proba().finally(() => { wznawianie = null; });
    return wznawianie;
  }

  let toastCzas = 0;
  function toast(tekst, blad) {
    const t = $("toast");
    t.textContent = tekst;
    t.classList.toggle("blad", !!blad);
    t.classList.add("widoczny");
    clearTimeout(toastCzas);
    toastCzas = setTimeout(() => t.classList.remove("widoczny"), blad ? 4500 : 2200);
  }

  const folderBiezacy = () => (S.sciezka && S.sciezka.includes("/") ? S.sciezka.slice(0, S.sciezka.lastIndexOf("/") + 1) : "");
  const urlZasobu = (nazwa) => "api/zasob?nazwa=" + q(nazwa) + "&obok=" + q(S.sciezka || "");

  // ------------------------------------------------------------------ Markdown + dodatki Obsidiana
  const md = window.markdownit({ html: true, linkify: true, breaks: LS.get("linie", false) });
  const mdDop = window.markdownit({ html: false, linkify: true, breaks: true });

  function rozdzielCel(inner) {
    const i = inner.indexOf("|");
    return i < 0 ? [inner.trim(), ""] : [inner.slice(0, i).trim(), inner.slice(i + 1).trim()];
  }

  function regulaWikilinku(state, silent) {
    const s = state.src, p = state.pos;
    let start = p, osadzenie = false;
    if (s.charCodeAt(p) === 0x21) { if (s.slice(p + 1, p + 3) !== "[[") return false; osadzenie = true; start = p + 1; }
    else if (s.slice(p, p + 2) !== "[[") return false;
    const koniec = s.indexOf("]]", start + 2);
    if (koniec < 0 || koniec > state.posMax) return false;
    const inner = s.slice(start + 2, koniec);
    if (!inner || inner.includes("\n") || inner.includes("[[")) return false;
    if (!silent) { const t = state.push("wikilink", "", 0); t.meta = { osadzenie, inner }; }
    state.pos = koniec + 2;
    return true;
  }

  function regulaZakreslenia(state, silent) {
    const s = state.src, p = state.pos;
    if (s.charCodeAt(p) !== 0x3d || s.charCodeAt(p + 1) !== 0x3d) return false;
    const koniec = s.indexOf("==", p + 2);
    if (koniec < 0 || koniec === p + 2 || koniec > state.posMax) return false;
    if (/^\s|\s$/.test(s.slice(p + 2, koniec))) return false;
    if (!silent) {
      state.push("mark_open", "mark", 1);
      const max = state.posMax;
      state.pos = p + 2; state.posMax = koniec;
      state.md.inline.tokenize(state);
      state.posMax = max;
      state.push("mark_close", "mark", -1);
    }
    state.pos = koniec + 2;
    return true;
  }

  function regulaTagu(state, silent) {
    const s = state.src, p = state.pos;
    if (s.charCodeAt(p) !== 0x23) return false;
    if (p > 0 && !/[\s(]/.test(s[p - 1])) return false;
    const m = /^#([\p{L}\p{N}_/-]+)/u.exec(s.slice(p, state.posMax));
    if (!m || !/[^\d]/.test(m[1])) return false;
    if (!silent) { const t = state.push("tag", "", 0); t.content = m[1]; }
    state.pos = p + m[0].length;
    return true;
  }

  function dodatkiObsidiana(state) {
    const t = state.tokens;
    const stos = [];
    for (let i = 0; i < t.length; i++) {
      const tok = t[i];
      if (tok.type === "blockquote_open") {
        let callout = null;
        const p = t[i + 1], inl = t[i + 2];
        if (p && p.type === "paragraph_open" && inl && inl.type === "inline") {
          const m = /^\[!([\w-]+)\]([+-]?)[ \t]*/.exec(inl.content);
          if (m) {
            const ch = inl.children;
            let k = ch.findIndex((c) => c.type === "softbreak" || c.type === "hardbreak");
            if (k < 0) k = ch.length;
            const tytul = ch.slice(0, k);
            if (tytul[0] && tytul[0].type === "text") tytul[0].content = tytul[0].content.replace(/^\[![\w-]+\][+-]?[ \t]*/, "");
            if (tytul.length && tytul[0].type === "text" && !tytul[0].content && tytul.length === 1) tytul.length = 0;
            callout = { typ: m[1].toLowerCase(), zwin: m[2], tytul };
            inl.children = ch.slice(k + 1);
            if (!inl.children.length) { p.hidden = true; t[i + 3].hidden = true; }
          }
        }
        tok.meta = { callout };
        stos.push(callout);
      } else if (tok.type === "blockquote_close") {
        tok.meta = { callout: stos.pop() };
      } else if (tok.type === "inline" && i >= 2 && t[i - 1].type === "paragraph_open" && t[i - 2].type === "list_item_open") {
        const c0 = tok.children[0];
        const m = c0 && c0.type === "text" && /^\[([ xX])\](?:[ \t]|$)/.exec(c0.content);
        if (m) {
          c0.content = c0.content.slice(m[0].length);
          const cb = new state.Token("html_inline", "", 0);
          cb.content = '<input type="checkbox" disabled' + (m[1] !== " " ? " checked" : "") + ">";
          tok.children.unshift(cb);
          t[i - 2].attrJoin("class", "zadanie");
        }
      }
    }
  }

  const IKONY_CALLOUT = {
    dopowiedzenie: '<path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    tip: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.2 1 2.1h5c0-.9.4-1.7 1-2.1A6 6 0 0 0 12 3z"/>',
    warning: '<path d="M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
    danger: '<circle cx="12" cy="12" r="9"/><path d="m15 9-6 6M9 9l6 6"/>',
    success: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    question: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>',
    quote: '<path d="M7 7h4v4c0 3-1.5 5-4 6M14 7h4v4c0 3-1.5 5-4 6"/>',
    example: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    note: '<path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4"/>',
    todo: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  };
  const GRUPY_CALLOUT = {
    hint: "tip", important: "tip", abstract: "tip", summary: "tip", tldr: "tip",
    check: "success", done: "success", help: "question", faq: "question",
    caution: "warning", attention: "warning", failure: "danger", fail: "danger", missing: "danger", error: "danger", bug: "danger",
    cite: "quote",
  };
  const ikonaCallout = (typ) => '<svg viewBox="0 0 24 24">' + (IKONY_CALLOUT[typ] || IKONY_CALLOUT[GRUPY_CALLOUT[typ]] || IKONY_CALLOUT.note) + "</svg>";

  md.inline.ruler.before("link", "wikilink", regulaWikilinku);
  md.inline.ruler.before("emphasis", "zakreslenie", regulaZakreslenia);
  md.inline.ruler.after("text", "tag", regulaTagu);
  md.core.ruler.push("obsidian", dodatkiObsidiana);

  md.renderer.rules.wikilink = (tokens, idx) => {
    const { osadzenie, inner } = tokens[idx].meta;
    const [cel, alias] = rozdzielCel(inner);
    if (osadzenie && OBRAZY.test(cel.split("#")[0])) {
      const m = /^(\d+)(?:x(\d+))?$/.exec(alias);
      const wym = m ? ' width="' + m[1] + '"' + (m[2] ? ' height="' + m[2] + '"' : "") : "";
      return '<img src="' + esc(urlZasobu(cel)) + '" alt="' + esc(m ? cel : alias || cel) + '"' + wym + ' loading="lazy">';
    }
    const [plik, nagl] = cel.split("#");
    const etykieta = alias || (nagl ? (plik ? plik + " › " : "") + nagl.replace(/^\^/, "") : plik);
    return '<a class="wikilink' + (osadzenie ? " osadzenie" : "") + '" data-cel="' + esc(cel) + '">' + (osadzenie ? "↪ " : "") + esc(etykieta) + "</a>";
  };
  md.renderer.rules.tag = (tokens, idx) => '<span class="tag">#' + esc(tokens[idx].content) + "</span>";
  md.renderer.rules.blockquote_open = (t, i, o, env, self) => {
    const c = t[i].meta && t[i].meta.callout;
    if (!c) return self.renderToken(t, i, o);
    const tytul = c.tytul.length ? self.renderInline(c.tytul, o, env) : esc(c.typ.charAt(0).toUpperCase() + c.typ.slice(1));
    const klasy = "callout" + (c.zwin ? " zwijany" : "") + (c.zwin === "-" ? " zwiniety" : "");
    return '<div class="' + klasy + '" data-typ="' + esc(c.typ) + '"><div class="callout-tytul">' + ikonaCallout(c.typ) + "<span>" + tytul + '</span></div><div class="callout-tresc">';
  };
  md.renderer.rules.blockquote_close = (t, i, o, env, self) => (t[i].meta && t[i].meta.callout ? "</div></div>" : self.renderToken(t, i, o));
  const domyslnyObraz = md.renderer.rules.image;
  md.renderer.rules.image = (t, i, o, env, self) => {
    const src = t[i].attrGet("src") || "";
    if (src && !/^(https?:|data:|blob:)/i.test(src)) {
      let nazwa = src;
      try { nazwa = decodeURI(src); } catch (e) { /* zostaje jak jest */ }
      t[i].attrSet("src", urlZasobu(nazwa));
    }
    t[i].attrSet("loading", "lazy");
    return domyslnyObraz(t, i, o, env, self);
  };

  // ------------------------------------------------------------------ frontmatter
  const odcytuj = (v) => { v = String(v).trim(); return /^(["']).*\1$/.test(v) ? v.slice(1, -1) : v; };

  function rozdzielFrontmatter(tekst) {
    const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(tekst);
    if (!m) return { fm: null, cialo: tekst };
    return { fm: parsujYaml(m[1]), cialo: tekst.slice(m[0].length) };
  }

  function parsujYaml(s) {
    const wynik = [];
    let biez = null;
    for (const linia of s.split(/\r?\n/)) {
      if (!linia.trim() || /^\s*#/.test(linia)) continue;
      const li = /^\s*-\s+(.*)$/.exec(linia) || /^\s*-$/.exec(linia);
      if (li && biez) {
        if (!Array.isArray(biez.v)) biez.v = biez.v ? [biez.v] : [];
        if (li[1] !== undefined) biez.v.push(odcytuj(li[1]));
        continue;
      }
      const kv = /^([^:\s][^:]*):\s*(.*)$/.exec(linia);
      if (kv && !/^\s/.test(linia)) {
        let v = kv[2].trim();
        if (/^\[.*\]$/.test(v)) v = v.slice(1, -1).split(",").map(odcytuj).filter(Boolean);
        else v = odcytuj(v);
        biez = { k: kv[1].trim(), v };
        wynik.push(biez);
      } else if (biez && typeof biez.v === "string") {
        biez.v = (biez.v + " " + linia.trim()).trim();
      }
    }
    return wynik;
  }

  function htmlWlasciwosci(fm) {
    if (!fm || !fm.length) return "";
    const wiersze = fm.map(({ k, v }) => {
      const klucz = esc(k.charAt(0).toUpperCase() + k.slice(1));
      let wartosc;
      if (Array.isArray(v) || /^(tags|tagi|aliases|cssclasses)$/i.test(k)) {
        const lista = Array.isArray(v) ? v : String(v).split(/[,\s]+/).filter(Boolean);
        wartosc = '<div class="pigulki">' + lista.map((x) => '<span class="pigulka">' + esc(String(x).replace(/^#/, "")) + "</span>").join("") + "</div>";
      } else {
        wartosc = md.renderInline(String(v));
      }
      return '<div class="klucz">' + klucz + '</div><div class="wartosc">' + wartosc + "</div>";
    });
    return '<div class="wlasciwosci">' + wiersze.join("") + "</div>";
  }

  // ------------------------------------------------------------------ renderowanie dokumentu
  function renderuj() {
    if (!S.dane) return;
    if (S.edytor || S.akapit) { S.czekaRender = true; return; }
    const pozycja = zapamietajPozycje();
    const { fm, cialo } = rozdzielFrontmatter(S.dane.tekst);
    const przedCialem = (S.dane.tekst.slice(0, S.dane.tekst.length - cialo.length).match(/\n/g) || []).length;
    const { tekst: zrodlo, mapa, liczba } = bezKomentarzy(cialo);
    const env = {};
    const tokeny = md.parse(zrodlo, env);
    const linie = zrodlo.split("\n");
    const czesci = [];
    let i = 0;
    while (i < tokeny.length) {
      const start = i;
      let poziom = 0;
      do { poziom += tokeny[i].nesting; i++; } while (i < tokeny.length && poziom > 0);
      const pierwszy = tokeny[start];
      const zr = pierwszy.map ? linie.slice(pierwszy.map[0], pierwszy.map[1]).join("\n") : "";
      const koniec = pierwszy.map ? pierwszy.map[1] : (czesci.length ? czesci[czesci.length - 1].koniec : 0);
      // linie pliku [od, do) tego bloku: do poprawki akapitu (z komentarzami %% w środku, jeśli są)
      const zakres = pierwszy.map ? [przedCialem + mapa[pierwszy.map[0]], przedCialem + (pierwszy.map[1] < mapa.length ? mapa[pierwszy.map[1]] : liczba)] : null;
      czesci.push({ html: md.renderer.render(tokeny.slice(start, i), md.options, env), zrodlo: zr, typ: pierwszy.type, tag: pierwszy.tag, koniec, zakres });
    }
    S.zrodloRender = zrodlo;
    S.konce = czesci.map((c) => c.koniec);
    let html = htmlWlasciwosci(fm) + htmlSzczeliny(-1);
    czesci.forEach((c, k) => {
      const klasa = c.typ === "heading_open" ? " nagl-" + c.tag.slice(1) : "";
      html += '<div class="blok' + klasa + '" data-b="' + k + '">' + c.html + "</div>" + htmlSzczeliny(k);
    });
    const tresc = $("tresc");
    tresc.innerHTML = html || '<p class="pusto">Plik jest pusty.</p>';
    S.bloki = czesci.map((c, k) => {
      const el = tresc.querySelector('.blok[data-b="' + k + '"]');
      return { hash: hash(norm(c.zrodlo)), tekst: norm(el.textContent), el, szczelina: el.nextElementSibling, zakres: c.zakres };
    });
    S.szczelinaStart = tresc.querySelector('.szczelina[data-k="-1"]');
    poprawLinki();
    zbudujSpis();
    wstawDopowiedzenia();
    S.slowa = S.bloki.reduce((n, b) => n + (b.tekst ? b.tekst.split(" ").length : 0), 0);
    przywrocPozycje(pozycja);
    aktualizujInfo();
  }

  // Komentarze Obsidiana %%…%% znikają z widoku, ale numery linii muszą zgadzać się z plikiem:
  // mapa[i] = linia ciała pliku, od której zaczyna się linia i tekstu bez komentarzy.
  function bezKomentarzy(cialo) {
    const mapa = [0];
    let wynik = "", linia = 0, ostatni = 0, m;
    const kopiuj = (fragment) => {
      for (let i = fragment.indexOf("\n"); i >= 0; i = fragment.indexOf("\n", i + 1)) mapa.push(++linia);
      wynik += fragment;
    };
    const re = /%%[\s\S]*?%%/g;
    while ((m = re.exec(cialo))) {
      kopiuj(cialo.slice(ostatni, m.index));
      linia += (m[0].match(/\n/g) || []).length;
      ostatni = m.index + m[0].length;
    }
    kopiuj(cialo.slice(ostatni));
    return { tekst: wynik, mapa, liczba: linia + 1 };
  }

  const htmlSzczeliny = (k) => '<div class="szczelina" data-k="' + k + '"><div class="strefa" title="Dodaj dopowiedzenie"><button class="plus" tabindex="-1">+</button></div></div>';

  function poprawLinki() {
    const tresc = $("tresc");
    for (const a of tresc.querySelectorAll("a[href]")) {
      const href = a.getAttribute("href");
      if (/^(https?:|mailto:)/i.test(href)) { a.target = "_blank"; a.rel = "noopener noreferrer"; }
      else if (!href.startsWith("#")) {
        let cel = href;
        try { cel = decodeURI(href); } catch (e) { /* bez zmian */ }
        a.dataset.wzgledny = cel;
      }
    }
    oznaczBrakujaceLinki();
    const uzyte = new Set();
    for (const h of tresc.querySelectorAll("h1,h2,h3,h4,h5,h6")) {
      let id = "h-" + bezOgonkow(h.textContent).replace(/[^\w]+/g, "-").replace(/^-|-$/g, "");
      while (uzyte.has(id)) id += "-";
      uzyte.add(id);
      h.id = id;
    }
  }

  function oznaczBrakujaceLinki() {
    if (!S.pliki.length) return;
    for (const a of $("tresc").querySelectorAll("a.wikilink")) {
      const [plik] = a.dataset.cel.split("#");
      a.classList.toggle("brak", !!plik && !znajdzNotatke(plik));
    }
  }

  function znajdzNotatke(cel) {
    const c = cel.replace(/\\/g, "/").replace(/\.md$/i, "").toLowerCase();
    const bez = (p) => p.toLowerCase().replace(/\.md$/, "");
    const dokladne = S.pliki.find((p) => bez(p) === c);
    if (dokladne) return dokladne;
    const pasujace = S.pliki.filter((p) => bez(p).endsWith("/" + c));
    if (!pasujace.length) return null;
    return pasujace.find((p) => p.startsWith(folderBiezacy())) || pasujace[0];
  }

  function znajdzNaglowek(tekst) {
    const szukany = bezOgonkow(norm(tekst));
    return [...$("tresc").querySelectorAll("h1,h2,h3,h4,h5,h6")].find((h) => bezOgonkow(norm(h.textContent)) === szukany);
  }

  // ------------------------------------------------------------------ pozycja czytania
  function zapamietajPozycje() {
    const p = $("przewijak");
    if (!S.bloki.length) return null;
    const gora = p.getBoundingClientRect().top;
    for (let k = 0; k < S.bloki.length; k++) {
      const r = S.bloki[k].el.getBoundingClientRect();
      if (r.bottom > gora) return { k, off: gora - r.top, hash: S.bloki[k].hash };
    }
    return { k: S.bloki.length - 1, off: 0 };
  }

  function przywrocPozycje(poz) {
    const p = $("przewijak");
    if (!poz || !S.bloki.length) return;
    let k = Math.min(poz.k, S.bloki.length - 1);
    if (poz.hash && S.bloki[k].hash !== poz.hash) {
      const inny = S.bloki.findIndex((b) => b.hash === poz.hash);
      if (inny >= 0) k = inny;
    }
    const el = S.bloki[k].el;
    p.scrollTop = el.getBoundingClientRect().top - p.getBoundingClientRect().top + p.scrollTop + (poz.off || 0);
    P.pozycja = p.scrollTop;
  }

  let zapisPozycji = 0;
  function zapiszPozycjeWkrotce() {
    clearTimeout(zapisPozycji);
    zapisPozycji = setTimeout(() => {
      if (!S.sciezka) return;
      const poz = LS.get("pozycje", {});
      poz[S.sciezka] = zapamietajPozycje();
      const klucze = Object.keys(poz);
      if (klucze.length > 200) delete poz[klucze[0]];
      LS.set("pozycje", poz);
    }, 400);
  }

  // blok, w którym jest linia czytania (do „N” i Ctrl+V)
  function blokCzytania() {
    const p = $("przewijak").getBoundingClientRect();
    const y = p.top + p.height * LINIA_CZYTANIA;
    let wynik = -1;
    for (let k = 0; k < S.bloki.length; k++) {
      const r = S.bloki[k].el.getBoundingClientRect();
      if (r.top <= y) wynik = k; else break;
    }
    return wynik;
  }

  // ------------------------------------------------------------------ spis treści
  function zbudujSpis() {
    const lista = $("spis-lista");
    lista.innerHTML = "";
    S.naglowki = [];
    for (const h of $("tresc").querySelectorAll(".blok > h1, .blok > h2, .blok > h3, .blok > h4")) {
      const poz = document.createElement("div");
      poz.className = "spis-poz";
      poz.dataset.poziom = h.tagName.slice(1);
      poz.title = h.textContent;
      poz.textContent = h.textContent;
      poz.addEventListener("click", () => { przewinDo(h); if (TELEFON.matches) wysun(null); });
      lista.appendChild(poz);
      S.naglowki.push({ h, poz });
    }
    if (!S.naglowki.length) lista.innerHTML = '<div class="spis-pusto">Ten plik nie ma nagłówków.</div>';
    zaznaczBiezacyNaglowek();
  }

  function przewinDo(el) {
    const p = $("przewijak");
    p.scrollTop = el.getBoundingClientRect().top - p.getBoundingClientRect().top + p.scrollTop - 24;
    P.pozycja = p.scrollTop;
  }

  function zaznaczBiezacyNaglowek() {
    if (!S.naglowki || !S.naglowki.length) return;
    const gora = $("przewijak").getBoundingClientRect().top + 90;
    let biez = null;
    for (const n of S.naglowki) { if (n.h.getBoundingClientRect().top <= gora) biez = n; else break; }
    for (const n of S.naglowki) n.poz.classList.toggle("biezacy", n === biez);
    if (biez && biez !== S.biezacyNaglowek) {
      S.biezacyNaglowek = biez;
      const lista = $("spis-lista"), r = biez.poz.getBoundingClientRect(), rl = lista.getBoundingClientRect();
      if (r.top < rl.top || r.bottom > rl.bottom) lista.scrollTop += r.top - rl.top - rl.height / 3;
    }
  }

  // ------------------------------------------------------------------ drzewo plików
  function zbudujDrzewo() {
    const korzen = { foldery: new Map(), pliki: [] };
    for (const p of S.pliki) {
      const czesci = p.split("/");
      let w = korzen;
      for (let i = 0; i < czesci.length - 1; i++) {
        if (!w.foldery.has(czesci[i])) w.foldery.set(czesci[i], { foldery: new Map(), pliki: [], sciezka: czesci.slice(0, i + 1).join("/") });
        w = w.foldery.get(czesci[i]);
      }
      w.pliki.push(p);
    }
    S.drzewo = korzen;
  }

  const IK_STRZALKA = '<svg class="strzalka" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>';
  const IK_PLIK = '<svg class="plik-ik" viewBox="0 0 24 24"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/></svg>';
  const otwarteFoldery = new Set(LS.get("otwarte", []));

  function rysujDrzewo() {
    const lista = $("drzewo-lista");
    const filtr = bezOgonkow($("filtr").value.trim());
    lista.innerHTML = "";
    if (filtr) {
      const slowa = filtr.split(/\s+/);
      const trafienia = S.pliki.filter((p) => { const x = bezOgonkow(p); return slowa.every((s) => x.includes(s)); }).slice(0, 300);
      for (const p of trafienia) lista.appendChild(wezelPliku(p, true));
      if (!trafienia.length) lista.innerHTML = '<div class="wezel" style="cursor:default;color:var(--tekst-slaby)">Brak plików</div>';
      return;
    }
    if (S.czeka && !S.pliki.length) { lista.appendChild(blokCzekania(false)); return; }
    if (S.folder === false && !window.CzytnikTelefon) { lista.appendChild(blokBezFolderu(false)); return; }
    if (S.sciezka) {
      const cz = S.sciezka.split("/");
      for (let i = 1; i < cz.length; i++) otwarteFoldery.add(cz.slice(0, i).join("/"));
    }
    rysujPoziom(S.drzewo, lista);
  }

  function rysujPoziom(w, cel) {
    const foldery = [...w.foldery.entries()].sort((a, b) => a[0].localeCompare(b[0], "pl"));
    for (const [nazwa, f] of foldery) {
      const el = document.createElement("div");
      el.className = "wezel folder" + (otwarteFoldery.has(f.sciezka) ? " otwarty" : "");
      el.innerHTML = IK_STRZALKA + '<span class="nazwa"></span>';
      el.querySelector(".nazwa").textContent = nazwa;
      el.title = nazwa;
      const dzieci = document.createElement("div");
      dzieci.className = "dzieci";
      el.addEventListener("click", () => {
        if (otwarteFoldery.has(f.sciezka)) otwarteFoldery.delete(f.sciezka); else otwarteFoldery.add(f.sciezka);
        LS.set("otwarte", [...otwarteFoldery]);
        el.classList.toggle("otwarty");
        if (el.classList.contains("otwarty")) { dzieci.innerHTML = ""; rysujPoziom(f, dzieci); dzieci.hidden = false; }
        else dzieci.hidden = true;
      });
      cel.appendChild(el);
      cel.appendChild(dzieci);
      if (otwarteFoldery.has(f.sciezka)) rysujPoziom(f, dzieci); else dzieci.hidden = true;
    }
    for (const p of [...w.pliki].sort((a, b) => a.localeCompare(b, "pl"))) cel.appendChild(wezelPliku(p, false));
  }

  function wezelPliku(p, zFolderem) {
    const el = document.createElement("div");
    const nazwa = p.split("/").pop().replace(/\.md$/i, "");
    el.className = "wezel plik" + (p === S.sciezka ? " aktywny" : "");
    el.dataset.sciezka = p;
    el.title = p;
    el.innerHTML = IK_PLIK + '<span class="nazwa"></span>' + (zFolderem ? '<span class="folder-w"></span>' : "");
    el.querySelector(".nazwa").textContent = nazwa;
    if (zFolderem) el.querySelector(".folder-w").textContent = p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "";
    el.addEventListener("click", (e) => {
      if (e.ctrlKey || e.metaKey) otworzWKarcie(p, true); else idzDo(p);
      if (TELEFON.matches) wysun(null);
    });
    el.addEventListener("mousedown", (e) => { if (e.button === 1) e.preventDefault(); }); // bez autoprzewijania kółkiem
    el.addEventListener("auxclick", (e) => { if (e.button === 1) { e.preventDefault(); otworzWKarcie(p, true); } });
    el.addEventListener("contextmenu", (e) => {
      if (TELEFON.matches) return; // na telefonie jeden plik naraz (karty są schowane)
      e.preventDefault();
      pokazMenuPliku(e.clientX, e.clientY, p);
    });
    el.draggable = true;
    el.addEventListener("dragstart", (e) => zacznijCiagniecieUlub(e, p, false));
    return el;
  }

  function zaznaczWDrzewie() {
    for (const el of $("drzewo-lista").querySelectorAll(".wezel.plik")) el.classList.toggle("aktywny", el.dataset.sciezka === S.sciezka);
    const akt = $("drzewo-lista").querySelector(".wezel.aktywny");
    if (akt) akt.scrollIntoView({ block: "nearest" });
  }

  async function wczytajDrzewo(odswiez, wTle) {
    try {
      const d = await api("api/drzewo" + (odswiez ? "?odswiez=1" : ""), { wTle });
      S.bezListy = false;
      if (wTle && d.czeka && d.czeka === S.czeka) return; // dalej czekamy na ten sam folder: nic nowego do pokazania
      S.czeka = d.czeka || "";
      S.pliki = d.pliki;
      S.vault = d.vault;
      S.folder = d.folder !== false; // telefon nie wysyła tego pola: tam folder wybiera się w menu „Otwórz”
      zbudujDrzewo();
      rysujDrzewo();
      zaznaczWDrzewie();
      oznaczBrakujaceLinki();
      odswiezFolder();
    } catch (e) {
      S.bezListy = true;
      if (!S.pliki.length) $("drzewo-lista").innerHTML = '<div class="wezel">Nie udało się wczytać plików</div>';
    }
  }

  // ------------------------------------------------------------------ folder z notatkami (opcjonalny)
  // Bez folderu czytnik otwiera dowolne pliki .md z komputera; folder (np. vault Obsidiana) dodaje listę
  // plików, wyszukiwarkę i linki [[...]]. Wybór i zmiana: przycisk tutaj albo w ustawieniach tekstu (Aa).
  function blokBezFolderu(duzy) {
    const el = document.createElement("div");
    el.className = "bez-folderu" + (duzy ? " powitanie" : "");
    el.innerHTML = (duzy ? "<h2>Czytnik MD</h2><p>Otwórz dowolny plik .md z komputera. Folder z notatkami jest opcjonalny.</p>"
      : "<p>Nie wybrano folderu z notatkami. Możesz czytać pojedyncze pliki albo wskazać folder, żeby mieć tu listę plików.</p>") +
      '<div class="opcje">' +
      '<button class="przycisk glowny" data-akcja="plik"><b>Otwórz plik .md</b><span>dowolny plik z komputera</span></button>' +
      '<button class="przycisk" data-akcja="folder"><b>Wybierz folder z notatkami</b><span>np. vault Obsidiana — lista plików, wyszukiwarka i linki [[...]]. Możesz to zrobić później.</span></button>' +
      "</div>";
    el.querySelector('[data-akcja="plik"]').addEventListener("click", otworzPlikZDysku);
    el.querySelector('[data-akcja="folder"]').addEventListener("click", wybierzFolder);
    return el;
  }

  // Folder wybrany wcześniej, którego chwilowo nie widać (po starcie komputera Dysk Google podłącza się
  // dopiero po chwili). Czytnik sprawdza co 3 s i sam wczytuje listę, ulubione i plik z karty.
  function blokCzekania(duzy) {
    const el = document.createElement("div");
    el.className = "bez-folderu" + (duzy ? " powitanie" : "");
    if (!duzy) {
      el.innerHTML = "<p>Czekam na folder „<b></b>”. Lista plików pojawi się sama.</p>";
      el.querySelector("b").textContent = S.czeka;
      return el;
    }
    el.innerHTML = "<h2>Czekam na folder z notatkami</h2>" +
      "<p>Folderu „<b></b>” jeszcze nie widać, na przykład dlatego, że Dysk Google dopiero się uruchamia. Gdy się pojawi, otworzę go sam, razem z Twoimi kartami.</p>" +
      '<div class="opcje"><button class="przycisk" data-akcja="folder"><b>Wybierz inny folder</b><span>jeśli folder został przeniesiony albo ma inną nazwę</span></button></div>';
    el.querySelector("p b").textContent = S.czeka;
    el.querySelector('[data-akcja="folder"]').addEventListener("click", wybierzFolder);
    return el;
  }

  async function sprawdzCzekanie() {
    const o = S.oczekiwany;
    if (o) {
      try { await api("api/stan?sciezka=" + q(o.sciezka), { wTle: true }); }
      catch (e) { if (!e.dane || e.dane.czeka) return; } // nadal nie ma dysku albo serwera
    }
    await wczytajDrzewo(true, true);
    if (S.czeka) return;
    wczytajUlubione();
    toast("Folder z notatkami jest już dostępny");
    if (!o || S.oczekiwany !== o) return; // w międzyczasie otwarto coś innego
    S.oczekiwany = null;
    K.nowa = o.nowa;
    await otworz(o.sciezka, o.naglowek);
  }

  // przycisk „Otwórz” w pasku: pojedynczy plik albo cały folder z notatkami
  function pokazMenuOtwierania() {
    const r = $("btn-otworz").getBoundingClientRect();
    const poz = [
      { tekst: "Otwórz plik .md…", akcja: otworzPlikZDysku },
      { tekst: "Otwórz folder (np. vault Obsidiana)…", akcja: wybierzFolder },
    ];
    if (S.folder || S.czeka) poz.push({ sep: true }, { podpis: "Otwarty folder: " + (S.czeka || S.vault) });
    pokazMenu(r.left, r.bottom + 6, poz);
  }

  async function otworzPlikZDysku() {
    try {
      const odp = await api("api/wybierz-plik", { method: "POST" });
      if (odp.plik) idzDo(odp.plik);
    } catch (e) { toast("Nie udało się otworzyć okna wyboru: " + e.message, true); }
  }

  async function wybierzFolder() {
    try {
      const odp = await api("api/wybierz-folder", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (odp.anulowano) return;
      S.oczekiwany = null;
      if (odp.poprzedni) { // karty z poprzedniego folderu zostają: dostają pełne ścieżki
        const pelna = (p) => (/^([a-z]:|[\\/])/i.test(p) ? p : odp.poprzedni.replace(/[\\/]$/, "") + "\\" + p.replace(/\//g, "\\"));
        K.lista = K.lista.map(pelna);
        zapiszKarty();
        rysujKarty();
        if (S.sciezka) S.sciezka = pelna(S.sciezka);
      }
      if (document.body.classList.contains("bez-drzewa")) przelaczPanel("bez-drzewa", "btn-drzewo"); // pokaż listę plików
      await wczytajDrzewo(true);
      await wczytajUlubione();
      toast("Otwarto folder „" + odp.vault + "”, plików .md: " + S.pliki.length);
      if (S.sciezka && odp.poprzedni) { S.przywroc = true; idzDo(S.sciezka); } // ta sama karta pod ścieżką w nowym folderze
    } catch (e) { toast("Nie udało się wybrać folderu: " + e.message, true); }
  }

  function odswiezFolder() {
    const nazwa = S.czeka || (S.folder ? S.vault : "");
    $("nazwa-folderu").textContent = nazwa || "nie wybrano";
    $("nazwa-folderu").title = S.czeka ? nazwa + " — chwilowo niedostępny" : nazwa;
    $("btn-zmien-folder").textContent = nazwa ? "Zmień" : "Wybierz";
    if (S.dane || window.CzytnikTelefon) return; // ekran powitalny tylko, gdy nie ma otwartego pliku
    const tresc = $("tresc");
    if (S.czeka && !S.folder) { tresc.innerHTML = ""; tresc.appendChild(blokCzekania(true)); return; }
    tresc.innerHTML = S.folder ? '<p class="pusto">Wybierz plik z listy po prawej albo <a href="#" data-akcja="plik">otwórz plik z dysku</a>.</p>' : "";
    if (!S.folder) tresc.appendChild(blokBezFolderu(true));
    const link = tresc.querySelector('a[data-akcja="plik"]');
    if (link) link.addEventListener("click", (e) => { e.preventDefault(); otworzPlikZDysku(); });
  }

  // ------------------------------------------------------------------ karty (kilka plików naraz)
  // Lista ścieżek plików w kartach i numer aktywnej. Aktywna karta = plik w S.sciezka; otworz() ustawia
  // kartę po wczytaniu pliku. Na telefonie rząd kart jest schowany (jeden plik naraz).
  const K = { lista: LS.get("karty", []).filter((x) => typeof x === "string"), akt: LS.get("kartaAkt", 0), nowa: false };

  function zapiszKarty() { LS.set("karty", K.lista); LS.set("kartaAkt", K.akt); }

  function ustawKarte(sciezka) {
    const jest = K.lista.indexOf(sciezka);
    if (jest >= 0) K.akt = jest; // plik już ma kartę — przełącz zamiast dublować
    else if (K.nowa || !K.lista.length) { K.akt = K.lista.length ? K.akt + 1 : 0; K.lista.splice(K.akt, 0, sciezka); }
    else K.lista[Math.min(K.akt, K.lista.length - 1)] = sciezka;
    K.akt = Math.max(0, Math.min(K.akt, K.lista.length - 1));
    K.nowa = false;
    zapiszKarty();
    rysujKarty();
  }

  function otworzWKarcie(sciezka, nowa, naglowek) {
    if (nowa && !TELEFON.matches && !K.lista.includes(sciezka)) K.nowa = true;
    idzDo(sciezka, naglowek);
  }

  function zamknijKarte(i) {
    if (K.lista.length <= 1 || i < 0 || i >= K.lista.length) return;
    const aktywna = i === K.akt;
    K.lista.splice(i, 1);
    if (i < K.akt || K.akt >= K.lista.length) K.akt = Math.max(0, K.akt - 1);
    if (aktywna) K.akt = Math.min(i, K.lista.length - 1);
    zapiszKarty();
    rysujKarty();
    if (aktywna) idzDo(K.lista[K.akt]);
  }

  function nastepnaKarta(krok) {
    if (K.lista.length < 2) return;
    idzDo(K.lista[(K.akt + krok + K.lista.length) % K.lista.length]);
  }

  const nazwaPliku = (p) => p.split(/[\\/]/).pop().replace(/\.md$/i, "");

  function rysujKarty() {
    const cel = $("karty-lista");
    cel.innerHTML = "";
    K.lista.forEach((p, i) => {
      const k = document.createElement("div");
      k.className = "karta" + (i === K.akt ? " aktywna" : "");
      k.title = p + (K.lista.length > 1 ? "\nPrzeciągnij, żeby zmienić kolejność" : "");
      k.dataset.sciezka = p;
      k.innerHTML = '<span class="nazwa"></span>' + (K.lista.length > 1 ? '<button class="zamknij-karte" title="Zamknij kartę (Ctrl+W)">×</button>' : "");
      k.querySelector(".nazwa").textContent = nazwaPliku(p);
      k.addEventListener("click", (e) => {
        if (przeciagnieta) return; // koniec przeciągania to nie kliknięcie
        if (e.target.closest(".zamknij-karte")) { zamknijKarte(i); return; }
        if (i !== K.akt) idzDo(p);
      });
      k.addEventListener("mousedown", (e) => { if (e.button === 1) e.preventDefault(); });
      k.addEventListener("auxclick", (e) => { if (e.button === 1) { e.preventDefault(); zamknijKarte(i); } });
      k.addEventListener("pointerdown", (e) => zacznijPrzeciaganie(e, k));
      cel.appendChild(k);
    });
    const akt = cel.querySelector(".aktywna");
    if (akt) akt.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  // Zmiana kolejności kart: złap kartę lewym przyciskiem i przesuń w prawo albo w lewo.
  // Karta jedzie za kursorem, a sąsiednie przeskakują, gdy kursor minie ich środek. Ruch i puszczenie
  // śledzimy w całym oknie: przycisk można puścić także poza rzędem kart.
  let ciagnieta = null, przeciagnieta = false;

  function zacznijPrzeciaganie(e, k) {
    if (e.button !== 0 || K.lista.length < 2 || e.target.closest(".zamknij-karte")) return;
    ciagnieta = { k, id: e.pointerId, startX: e.clientX, ruszona: false };
    window.addEventListener("pointermove", ruchKarty);
    window.addEventListener("pointerup", puscKarte);
    window.addEventListener("pointercancel", puscKarte);
  }

  function ruchKarty(e) {
    const C = ciagnieta;
    if (!C || e.pointerId !== C.id) return;
    if (!C.ruszona) {
      if (Math.abs(e.clientX - C.startX) < 5) return; // drobne drgnięcie = zwykłe kliknięcie
      C.ruszona = true;
      C.k.classList.add("przeciagana");
      document.body.classList.add("ciagniecie-karty");
    }
    const przed = C.k.offsetLeft;
    const srodek = (el) => el.getBoundingClientRect().left + el.offsetWidth / 2;
    // przy szybkim ruchu karta może minąć kilka sąsiednich naraz
    // (przestawiamy sąsiadów, a nie samą kartę, żeby przeglądarka nie zgubiła jej w trakcie ruchu)
    while (C.k.nextElementSibling && e.clientX > srodek(C.k.nextElementSibling)) C.k.before(C.k.nextElementSibling);
    while (C.k.previousElementSibling && e.clientX < srodek(C.k.previousElementSibling)) C.k.after(C.k.previousElementSibling);
    C.startX += C.k.offsetLeft - przed; // karta zostaje pod kursorem po przeskoku
    C.k.style.transform = "translateX(" + (e.clientX - C.startX) + "px)";
  }

  function puscKarte(e) {
    const C = ciagnieta;
    if (!C || e.pointerId !== C.id) return;
    ciagnieta = null;
    window.removeEventListener("pointermove", ruchKarty);
    window.removeEventListener("pointerup", puscKarte);
    window.removeEventListener("pointercancel", puscKarte);
    if (!C.ruszona) return;
    przeciagnieta = true;
    setTimeout(() => { przeciagnieta = false; }, 0);
    C.k.classList.remove("przeciagana");
    document.body.classList.remove("ciagniecie-karty");
    C.k.style.transform = "";
    K.lista = [...$("karty-lista").children].map((x) => x.dataset.sciezka);
    K.akt = Math.max(0, K.lista.indexOf(S.sciezka));
    zapiszKarty();
    rysujKarty();
  }

  // Menu prawego przycisku: pozycje = [{tekst, skrot?, akcja}] albo {naglowek} / {sep: true}.
  function pokazMenu(x, y, pozycje) {
    const m = $("menu-pliku");
    m.innerHTML = "";
    for (const p of pozycje) {
      if (p.sep) { m.appendChild(document.createElement("hr")); continue; }
      if (p.naglowek) { const n = document.createElement("div"); n.className = "menu-naglowek"; n.textContent = p.naglowek; m.appendChild(n); continue; }
      if (p.podpis) { const n = document.createElement("div"); n.className = "menu-podpis"; n.textContent = p.podpis; m.appendChild(n); continue; }
      const b = document.createElement("button");
      b.setAttribute("role", "menuitem");
      b.textContent = p.tekst;
      if (p.skrot) { const s = document.createElement("span"); s.textContent = p.skrot; b.appendChild(s); }
      if (p.niebezpieczne) b.classList.add("niebezpieczne");
      b.addEventListener("click", () => { schowajMenuPliku(); p.akcja(); });
      m.appendChild(b);
    }
    m.hidden = false;
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 6)) + "px";
    m.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 6)) + "px";
  }
  const schowajMenuPliku = () => { $("menu-pliku").hidden = true; };

  function pokazMenuPliku(x, y, sciezka, naglowek) {
    const ulub = jestUlubiony(sciezka);
    pokazMenu(x, y, [
      { tekst: "Otwórz", akcja: () => otworzWKarcie(sciezka, false, naglowek) },
      { tekst: "Otwórz w nowej karcie", skrot: "Ctrl+klik", akcja: () => otworzWKarcie(sciezka, true, naglowek) },
      { sep: true },
      ulub ? { tekst: "Usuń z ulubionych", akcja: () => usunZUlubionych(sciezka) }
        : { tekst: "Dodaj do ulubionych", skrot: "♡", akcja: () => dodajDoUlubionych(sciezka, null) },
    ]);
  }

  // ------------------------------------------------------------------ ulubione (serce, klawisz Y)
  // Odnośniki do plików .md (nic nie jest kopiowane) i foldery, które je porządkują (jeden poziom).
  // Zapis: ulubione.json obok czytnika (pełne ścieżki, więc działa też bez folderu z notatkami);
  // na telefonie w pamięci aplikacji. Element pliku z serwera: {typ, sciezka (do otwarcia), nazwa, istnieje}.
  const U = { elementy: [], wczytane: false };
  const otwarteUlub = new Set(LS.get("ulubZwiniete", []));   // tu trzymamy ZWINIĘTE foldery

  const wszystkiePlikiUlub = () => U.elementy.flatMap((e) => (e.typ === "folder" ? e.elementy : [e]));
  const jestUlubiony = (sciezka) => wszystkiePlikiUlub().some((p) => p.sciezka === sciezka);

  async function wczytajUlubione() {
    try {
      const d = await api("api/ulubione");
      U.elementy = Array.isArray(d.elementy) ? d.elementy : [];
      U.wczytane = true;
    } catch (e) { U.elementy = []; }
    rysujUlubione();
  }

  async function zapiszUlubione() {
    const bez = (p) => ({ typ: "plik", sciezka: p.sciezka });
    const elementy = U.elementy.map((e) => (e.typ === "folder" ? { typ: "folder", id: e.id, nazwa: e.nazwa, elementy: e.elementy.map(bez) } : bez(e)));
    try {
      await api("api/ulubione", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ elementy }) });
    } catch (e) { toast("Nie udało się zapisać ulubionych: " + e.message, true); }
    await wczytajUlubione();
  }

  function wyjmijZUlubionych(sciezka) { // usuwa plik z listy (z folderu też); zwraca element albo null
    for (const lista of [U.elementy, ...U.elementy.filter((e) => e.typ === "folder").map((f) => f.elementy)]) {
      const i = lista.findIndex((p) => p.typ === "plik" && p.sciezka === sciezka);
      if (i >= 0) return lista.splice(i, 1)[0];
    }
    return null;
  }

  function wstawDoUlubionych(el, folderId) {
    const f = folderId && U.elementy.find((e) => e.typ === "folder" && e.id === folderId);
    if (f) { f.elementy.push(el); otwarteUlub.delete(folderId); LS.set("ulubZwiniete", [...otwarteUlub]); }
    else U.elementy.push(el);
  }

  async function dodajDoUlubionych(sciezka, folderId) {
    if (!sciezka) return;
    const byl = wyjmijZUlubionych(sciezka);
    wstawDoUlubionych(byl || { typ: "plik", sciezka, nazwa: nazwaPliku(sciezka), istnieje: true }, folderId);
    if (!byl) toast("Dodano do ulubionych: " + nazwaPliku(sciezka));
    await zapiszUlubione();
  }

  async function usunZUlubionych(sciezka) {
    if (!wyjmijZUlubionych(sciezka)) return;
    toast("Usunięto z ulubionych: " + nazwaPliku(sciezka));
    await zapiszUlubione();
  }

  function przelaczUlubiony() {
    if (!S.sciezka) { toast("Najpierw otwórz plik", true); return; }
    if (jestUlubiony(S.sciezka)) usunZUlubionych(S.sciezka); else dodajDoUlubionych(S.sciezka, null);
  }

  // nazwa folderu wpisywana w wierszu listy (nowy folder albo zmiana nazwy)
  function poleNazwy(cel, poczatek, gotowe) {
    const wej = document.createElement("input");
    wej.className = "ulub-nazwa-pole";
    wej.value = poczatek;
    wej.placeholder = "Nazwa folderu";
    cel.replaceWith(wej);
    wej.focus();
    wej.select();
    let koniec = false;
    const zakoncz = (zapisz) => {
      if (koniec) return;
      koniec = true;
      const n = wej.value.trim();
      if (zapisz && n) gotowe(n); else rysujUlubione();
    };
    wej.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); zakoncz(true); }
      else if (e.key === "Escape") { e.preventDefault(); zakoncz(false); }
    });
    wej.addEventListener("blur", () => zakoncz(true));
  }

  function nowyFolderUlub() {
    if (document.body.classList.contains("bez-ulub")) przelaczPanel("bez-ulub", "btn-ulub");
    const wiersz = document.createElement("div");
    $("ulub-lista").prepend(wiersz);
    const pusto = $("ulub-lista").querySelector(".spis-pusto");
    if (pusto) pusto.remove();
    poleNazwy(wiersz, "", async (nazwa) => {
      U.elementy.unshift({ typ: "folder", id: "f" + Date.now().toString(36), nazwa, elementy: [] });
      await zapiszUlubione();
    });
  }

  async function usunFolderUlub(f) {
    const ile = f.elementy.length;
    if (!(await potwierdz("Usunąć folder „" + f.nazwa + "”?", ile ? "Pliki z folderu (" + ile + ") zostaną w Ulubionych, poza folderem." : "Folder jest pusty."))) return;
    const i = U.elementy.indexOf(f);
    U.elementy.splice(i, 1, ...f.elementy);
    await zapiszUlubione();
  }

  // przeciąganie: plik z listy plików albo z Ulubionych → folder albo główna lista Ulubionych
  const TYP_CIAGNIECIA = "text/x-czytnik-plik";
  function zacznijCiagniecieUlub(e, sciezka, zUlubionych) {
    e.dataTransfer.setData(TYP_CIAGNIECIA, JSON.stringify({ sciezka, zUlubionych }));
    e.dataTransfer.setData("text/plain", sciezka);
    e.dataTransfer.effectAllowed = "copyMove";
  }
  function celUpuszczenia(el, folderId) {
    el.addEventListener("dragover", (e) => {
      if (!e.dataTransfer.types.includes(TYP_CIAGNIECIA)) return;
      e.preventDefault();
      e.stopPropagation();
      for (const x of document.querySelectorAll(".cel-upuszczenia")) if (x !== el) x.classList.remove("cel-upuszczenia");
      el.classList.add("cel-upuszczenia");
    });
    el.addEventListener("dragleave", (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove("cel-upuszczenia"); });
    el.addEventListener("drop", (e) => {
      const dane = e.dataTransfer.getData(TYP_CIAGNIECIA);
      el.classList.remove("cel-upuszczenia");
      if (!dane) return;
      e.preventDefault();
      e.stopPropagation();
      const { sciezka } = JSON.parse(dane);
      dodajDoUlubionych(sciezka, folderId);
    });
  }

  const IK_SERCE = '<svg class="serce-ik" viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>';

  function wierszPlikuUlub(p, folder) {
    const el = document.createElement("div");
    el.className = "wezel plik ulub-plik" + (p.sciezka === S.sciezka ? " aktywny" : "") + (p.istnieje === false ? " brak" : "");
    el.title = p.istnieje === false ? "Nie ma tego pliku: " + p.sciezka : p.sciezka;
    el.innerHTML = IK_PLIK + '<span class="nazwa"></span>';
    el.querySelector(".nazwa").textContent = p.nazwa || nazwaPliku(p.sciezka);
    el.addEventListener("click", (e) => {
      if (p.istnieje === false && !S.czeka) { toast("Nie ma tego pliku: " + p.sciezka, true); return; }
      if (e.ctrlKey || e.metaKey) otworzWKarcie(p.sciezka, true); else otworzWKarcie(p.sciezka, false);
      if (TELEFON.matches) wysun(null);
    });
    el.addEventListener("mousedown", (e) => { if (e.button === 1) e.preventDefault(); });
    el.addEventListener("auxclick", (e) => { if (e.button === 1 && p.istnieje !== false) { e.preventDefault(); otworzWKarcie(p.sciezka, true); } });
    el.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      const foldery = U.elementy.filter((x) => x.typ === "folder" && x !== folder);
      const poz = [];
      if (p.istnieje !== false) poz.push({ tekst: "Otwórz", akcja: () => otworzWKarcie(p.sciezka, false) },
        { tekst: "Otwórz w nowej karcie", skrot: "Ctrl+klik", akcja: () => otworzWKarcie(p.sciezka, true) }, { sep: true });
      if (foldery.length || folder) {
        poz.push({ naglowek: "Przenieś do folderu" });
        for (const f of foldery) poz.push({ tekst: f.nazwa, akcja: () => dodajDoUlubionych(p.sciezka, f.id) });
        if (folder) poz.push({ tekst: "Bez folderu", akcja: () => dodajDoUlubionych(p.sciezka, null) });
        poz.push({ sep: true });
      }
      poz.push({ tekst: "Usuń z ulubionych", niebezpieczne: true, akcja: () => usunZUlubionych(p.sciezka) });
      pokazMenu(e.clientX, e.clientY, poz);
    });
    el.draggable = true;
    el.addEventListener("dragstart", (e) => zacznijCiagniecieUlub(e, p.sciezka, true));
    return el;
  }

  function rysujUlubione() {
    const lista = $("ulub-lista");
    lista.innerHTML = "";
    const foldery = U.elementy.filter((e) => e.typ === "folder");
    const pliki = U.elementy.filter((e) => e.typ !== "folder");
    for (const f of foldery) {
      const zwiniety = otwarteUlub.has(f.id);
      const el = document.createElement("div");
      el.className = "wezel folder ulub-folder" + (zwiniety ? "" : " otwarty");
      el.innerHTML = IK_STRZALKA + '<span class="nazwa"></span><span class="ile"></span>';
      el.querySelector(".nazwa").textContent = f.nazwa;
      el.querySelector(".ile").textContent = f.elementy.length || "";
      el.title = f.nazwa;
      el.addEventListener("click", () => { // bez przerysowania listy, żeby działał dwuklik (zmiana nazwy)
        const zwin = !otwarteUlub.has(f.id);
        if (zwin) otwarteUlub.add(f.id); else otwarteUlub.delete(f.id);
        LS.set("ulubZwiniete", [...otwarteUlub]);
        el.classList.toggle("otwarty", !zwin);
        el.nextElementSibling.hidden = zwin;
      });
      el.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        pokazMenu(e.clientX, e.clientY, [
          { tekst: "Zmień nazwę", akcja: () => poleNazwy(el.querySelector(".nazwa"), f.nazwa, async (n) => { f.nazwa = n; await zapiszUlubione(); }) },
          { tekst: "Usuń folder", niebezpieczne: true, akcja: () => usunFolderUlub(f) },
        ]);
      });
      el.addEventListener("dblclick", (e) => { e.preventDefault(); poleNazwy(el.querySelector(".nazwa"), f.nazwa, async (n) => { f.nazwa = n; await zapiszUlubione(); }); });
      celUpuszczenia(el, f.id);
      lista.appendChild(el);
      const dzieci = document.createElement("div");
      dzieci.className = "dzieci";
      dzieci.hidden = zwiniety;
      if (!f.elementy.length) dzieci.innerHTML = '<div class="ulub-pusty-folder">przeciągnij tu plik</div>';
      for (const p of f.elementy) dzieci.appendChild(wierszPlikuUlub(p, f));
      celUpuszczenia(dzieci, f.id);
      lista.appendChild(dzieci);
    }
    for (const p of pliki) lista.appendChild(wierszPlikuUlub(p, null));
    if (!U.elementy.length) lista.innerHTML = '<div class="spis-pusto">Kliknij ♡ przy nazwie pliku albo przeciągnij tu plik z listy.</div>';
    odswiezSerce();
  }

  function odswiezSerce() {
    const b = $("btn-serce");
    b.hidden = !S.sciezka;
    const ulub = !!S.sciezka && jestUlubiony(S.sciezka);
    b.classList.toggle("aktywne", ulub);
    b.title = ulub ? "W ulubionych — kliknij, żeby usunąć" : "Dodaj do ulubionych";
  }

  // ------------------------------------------------------------------ otwieranie plików
  function idzDo(sciezka, naglowek) {
    let h = "p=" + q(sciezka).replace(/%2F/g, "/");
    if (naglowek) h += "&h=" + q(naglowek);
    if (location.hash.slice(1) === h) otworzZHasha(); else location.hash = h;
  }

  function otworzZHasha() {
    const p = new URLSearchParams(location.hash.slice(1));
    const plik = p.get("p");
    if (plik) otworz(plik, p.get("h"));
  }

  async function otworz(sciezka, naglowek) {
    if (S.edytor && !zamknijEdytor(false)) { K.nowa = false; return; }
    if (S.akapit && !zamknijEdycjeAkapitu(false)) { K.nowa = false; return; }
    const tenSam = S.dane && sciezka === S.sciezka && !S.przywroc;
    S.przywroc = false;
    if (S.sciezka && !tenSam) { clearTimeout(zapisPozycji); zapiszPozycjeTeraz(); }
    stop();
    let dane;
    try {
      dane = await api("api/plik?sciezka=" + q(sciezka));
    } catch (e) {
      if (e.dane && e.dane.czeka) { // dysk z plikiem jeszcze się nie podłączył: otworzymy, gdy się pojawi
        S.oczekiwany = { sciezka, naglowek, nowa: K.nowa };
        K.nowa = false;
        if (S.dane) toast("„" + e.dane.czeka + "” jest chwilowo niedostępny. Otworzę plik, gdy tylko się pojawi.");
        return;
      }
      K.nowa = false;
      toast(e.status === 404 ? "Nie ma takiego pliku: " + sciezka : "Nie udało się otworzyć: " + e.message, true);
      return;
    }
    S.oczekiwany = null;
    const stara = dane.sciezka === sciezka ? -1 : K.lista.indexOf(sciezka); // ta sama karta pod inną ścieżką
    if (stara >= 0) {
      if (K.lista.includes(dane.sciezka)) K.lista.splice(stara, 1); else K.lista[stara] = dane.sciezka;
      K.nowa = false;
    }
    S.sciezka = dane.sciezka;
    S.dane = dane;
    S.mtime = dane.mtime;
    try { S.dop = normalizujDop(await api("api/dopowiedzenia?sciezka=" + q(S.sciezka))); }
    catch (e) { S.dop = normalizujDop({}); toast("Nie udało się wczytać dopowiedzeń: " + e.message, true); }
    LS.set("ostatni", S.sciezka);
    ustawKarte(S.sciezka);
    if (U.wczytane) rysujUlubione();
    document.title = dane.nazwa + " — Czytnik MD";
    const czesci = TELEFON.matches ? dane.czesci.slice(-1) : dane.czesci; // telefon: tylko nazwa pliku
    $("okruszki").innerHTML = czesci.map((c, i) => (i === czesci.length - 1 ? "<b>" + esc(c) + "</b>" : esc(c))).join('<span class="sep">\\</span>');
    S.bloki = [];
    $("przewijak").scrollTop = 0;
    renderuj();
    const pozycje = LS.get("pozycje", {});
    const zapisana = tenSam ? null : pozycje[S.sciezka] || pozycje[sciezka];
    if (naglowek) {
      const h = znajdzNaglowek(naglowek.replace(/^\^/, ""));
      if (h) przewinDo(h);
    } else if (zapisana) {
      przywrocPozycje(zapisana);
    }
    zaznaczWDrzewie();
    if (S.drzewo && !$("filtr").value) rysujDrzewo(), zaznaczWDrzewie();
  }

  function zapiszPozycjeTeraz() {
    if (!S.sciezka) return;
    const poz = LS.get("pozycje", {});
    poz[S.sciezka] = zapamietajPozycje();
    LS.set("pozycje", poz);
  }

  function normalizujDop(d) {
    return { dopowiedzenia: Array.isArray(d.dopowiedzenia) ? d.dopowiedzenia : [], obrazy: d.obrazy || {}, mtime: d.mtime === undefined ? null : d.mtime };
  }

  // obserwowanie zmian na dysku (np. Claude poprawił scenariusz)
  let sprawdzanie = false;
  async function sprawdzZmiany() {
    if (sprawdzanie) return; // poprzednie sprawdzenie jeszcze trwa (np. wznawiamy serwer)
    sprawdzanie = true;
    try {
      if (S.czeka || S.oczekiwany) await sprawdzCzekanie();
      else if (S.bezListy) await wczytajDrzewo(false, true);
      await sprawdzPlik();
    }
    catch (e) { /* spróbujemy za chwilę */ }
    finally { sprawdzanie = false; }
  }

  async function sprawdzPlik() {
    if (!S.sciezka || S.akapit) { await api("api/ping", { wTle: true }); return; } // przy poprawce akapitu: konflikt sprawdza zapis
    const sciezka = S.sciezka;
    let st;
    try { st = await api("api/stan?sciezka=" + q(sciezka), { wTle: true }); } catch (e) { return; }
    if (S.sciezka !== sciezka) return; // w trakcie pytania przełączono kartę: odpowiedź dotyczy innego pliku
    if (st.mtime && st.mtime !== S.mtime) {
      try {
        const dane = await api("api/plik?sciezka=" + q(sciezka));
        if (S.sciezka !== sciezka) return;
        S.dane = dane;
        S.mtime = dane.mtime;
        renderuj();
        toast("Plik zmienił się na dysku — odświeżono");
      } catch (e) { /* spróbujemy za chwilę */ }
    }
    if (st.mtimeDopowiedzen !== S.dop.mtime && !S.edytor) {
      try {
        const dop = normalizujDop(await api("api/dopowiedzenia?sciezka=" + q(sciezka)));
        if (S.sciezka === sciezka) { S.dop = dop; wstawDopowiedzenia(); }
      } catch (e) { /* później */ }
    }
  }

  // ------------------------------------------------------------------ dopowiedzenia
  const IK_DOP = '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4"/></svg>';

  function kotwica(k) {
    if (k < 0) return { hash: "start", indeks: -1, skrot: "" };
    const b = S.bloki[k];
    return { hash: b.hash, indeks: k, skrot: b.tekst.slice(0, 120) };
  }

  function przypnij(d) {
    const po = d.po || {};
    if (po.hash === "start") return -1;
    let najlepszy = null, odl = Infinity;
    const ocen = (k) => { const x = Math.abs(k - (po.indeks || 0)); if (x < odl) { odl = x; najlepszy = k; } };
    S.bloki.forEach((b, k) => { if (b.hash === po.hash) ocen(k); });
    if (najlepszy !== null) return najlepszy;
    const pref = norm(po.skrot).slice(0, 50);
    if (pref.length >= 12) S.bloki.forEach((b, k) => { if (b.tekst.startsWith(pref)) ocen(k); });
    return najlepszy;
  }

  function elementDopowiedzenia(d, nieprzypiete) {
    const el = document.createElement("div");
    el.className = "dopowiedzenie";
    el.dataset.id = d.id;
    el.innerHTML = '<div class="dop-naglowek">' + IK_DOP + '<span>Dopowiedzenie</span><span class="dop-akcje">' +
      '<button data-akcja="edytuj">Edytuj</button><button data-akcja="usun">Usuń</button></span></div>' +
      '<div class="dop-tresc"></div><div class="dop-obrazy"></div>';
    el.querySelector(".dop-tresc").innerHTML = d.tekst ? mdDop.render(d.tekst) : "";
    for (const a of el.querySelectorAll(".dop-tresc a[href]")) { a.target = "_blank"; a.rel = "noopener noreferrer"; }
    const obrazy = el.querySelector(".dop-obrazy");
    for (const id of d.obrazy || []) {
      const src = S.dop.obrazy[id];
      if (!src) continue;
      const img = document.createElement("img");
      img.src = src;
      img.alt = "obrazek z dopowiedzenia";
      obrazy.appendChild(img);
    }
    if (!obrazy.children.length) obrazy.remove();
    if (nieprzypiete && d.po && d.po.skrot) {
      const c = document.createElement("div");
      c.className = "cytat-po";
      c.textContent = "Było po: „" + d.po.skrot.slice(0, 90) + (d.po.skrot.length > 90 ? "…" : "") + "”";
      el.appendChild(c);
    }
    return el;
  }

  function wstawDopowiedzenia() {
    wstawDopowiedzeniaDoTekstu();
    zbudujListeDop();
    odswiezPrzyciskiHistorii();
  }

  function wstawDopowiedzeniaDoTekstu() {
    const tresc = $("tresc");
    for (const el of tresc.querySelectorAll(".dopowiedzenie, .nieprzypiete")) el.remove();
    if (!S.bloki.length && !S.szczelinaStart) return;
    const nieprzypiete = [];
    const posortowane = [...S.dop.dopowiedzenia].sort((a, b) => String(a.utworzono || "").localeCompare(String(b.utworzono || "")));
    for (const d of posortowane) {
      const k = przypnij(d);
      if (k === null) { nieprzypiete.push(d); continue; }
      const szczelina = k < 0 ? S.szczelinaStart : S.bloki[k].szczelina;
      szczelina.before(elementDopowiedzenia(d, false));
    }
    if (nieprzypiete.length) {
      const sekcja = document.createElement("div");
      sekcja.className = "nieprzypiete";
      sekcja.innerHTML = "<h4>Nieprzypięte dopowiedzenia</h4><p class=\"wyjasnienie\">Akapit, po którym je dodano, zmienił się albo zniknął. Skopiuj treść w nowe miejsce albo usuń.</p>";
      for (const d of nieprzypiete) sekcja.appendChild(elementDopowiedzenia(d, true));
      tresc.appendChild(sekcja);
    }
  }

  // Jedyna droga zapisu dopowiedzeń: świeży stan z dysku → zmiana → zapis.
  // ids = dopowiedzenie (albo lista, albo "*" = wszystkie), których dotyczy zmiana; do historii (Cofnij / Ponów)
  // trafia wersja każdego z nich przed i po zmianie.
  async function zmienDopowiedzenia(zmiana, ids, bezHistorii, opis) {
    const swieze = normalizujDop(await api("api/dopowiedzenia?sciezka=" + q(S.sciezka)));
    const lista = ids === "*" ? swieze.dopowiedzenia.map((d) => d.id) : ids ? [].concat(ids) : [];
    const przed = lista.map((id) => wersjaDop(swieze, id));
    zmiana(swieze);
    const odp = await api("api/dopowiedzenia?sciezka=" + q(S.sciezka), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(swieze),
    });
    swieze.mtime = odp.mtime;
    S.dop = swieze;
    const zmiany = lista.map((id, i) => ({ id, przed: przed[i], po: wersjaDop(swieze, id) }))
      .filter((x) => JSON.stringify(x.przed) !== JSON.stringify(x.po));
    if (zmiany.length && !bezHistorii) {
      const h = historia();
      const z = zmiany[0];
      h.cofnij.push({ zmiany, opis: opis || (!z.przed ? "dodanie dopowiedzenia" : !z.po ? "usunięcie dopowiedzenia" : "edycja dopowiedzenia") });
      h.ponow = [];
    }
    odswiezPrzyciskiHistorii();
    return zmiany;
  }

  // ------------------------------------------------------------------ cofnij / ponów (Alt+Q / Alt+E)
  // Każdy plik ma własną historię na czas działania czytnika, bez limitu kroków. Krok pamięta wersje dopowiedzeń
  // (jednego albo wszystkich przy „usuń wszystkie”) przed i po zmianie; obrazki są współdzielone, a nie kopiowane.
  // Cofnięcie przywraca tę wersję w aktualnym pliku z dysku, więc nie kasuje innych zmian.
  const HISTORIA = new Map();
  function historia() {
    if (!HISTORIA.has(S.sciezka)) HISTORIA.set(S.sciezka, { cofnij: [], ponow: [] });
    return HISTORIA.get(S.sciezka);
  }

  function wersjaDop(stan, id) {
    const d = stan.dopowiedzenia.find((x) => x.id === id);
    if (!d) return null;
    const obrazy = {};
    for (const o of d.obrazy || []) if (stan.obrazy[o]) obrazy[o] = stan.obrazy[o];
    return { d: JSON.parse(JSON.stringify(d)), obrazy };
  }

  function ustawWersjeDop(stan, id, w) {
    const stary = stan.dopowiedzenia.find((x) => x.id === id);
    if (stary) {
      for (const o of stary.obrazy || []) if (!w || !(o in w.obrazy)) delete stan.obrazy[o];
      stan.dopowiedzenia = stan.dopowiedzenia.filter((x) => x.id !== id);
    }
    if (w) {
      stan.dopowiedzenia.push(JSON.parse(JSON.stringify(w.d)));
      Object.assign(stan.obrazy, w.obrazy);
    }
  }

  let historiaZajeta = false;
  async function krokHistorii(wstecz) {
    if (!S.sciezka || historiaZajeta) return;
    if (S.edytor) { toast("Najpierw zapisz albo anuluj dopowiedzenie", true); return; }
    if (S.akapit) { toast("Najpierw zapisz albo anuluj poprawkę tekstu", true); return; }
    const h = historia();
    const krok = (wstecz ? h.cofnij : h.ponow).pop();
    if (!krok) { toast(wstecz ? "Nie ma czego cofnąć" : "Nie ma czego ponowić"); return; }
    historiaZajeta = true;
    try {
      if (krok.tekst) {
        // tylko gdy plik jest dokładnie w stanie po tej poprawce (przed nią przy ponawianiu): inne zmiany zostają
        if (S.dane.tekst !== (wstecz ? krok.tekst.po : krok.tekst.przed)) throw new Error("plik zmienił się od tej poprawki, więc jej nie ruszam, żeby nie skasować innych zmian");
        const nowy = wstecz ? krok.tekst.przed : krok.tekst.po;
        const odp = await zapiszTekst(S.sciezka, nowy, S.mtime);
        S.dane = Object.assign({}, S.dane, { tekst: nowy, mtime: odp.mtime });
        S.mtime = odp.mtime;
        renderuj();
      }
      if (krok.zmiany.length) {
        await zmienDopowiedzenia((s) => { for (const x of krok.zmiany) ustawWersjeDop(s, x.id, wstecz ? x.przed : x.po); },
          krok.zmiany.map((x) => x.id), true);
      }
      (wstecz ? h.ponow : h.cofnij).push(krok);
      wstawDopowiedzenia();
      toast((wstecz ? "Cofnięto: " : "Ponowiono: ") + krok.opis);
      pokazMiejsceDop(krok);
    } catch (e) {
      (wstecz ? h.cofnij : h.ponow).push(krok);
      toast("Nie udało się: " + e.message, true);
    } finally {
      historiaZajeta = false;
      odswiezPrzyciskiHistorii();
    }
  }

  function odswiezPrzyciskiHistorii() {
    const h = S.sciezka ? historia() : { cofnij: [], ponow: [] };
    $("btn-cofnij").disabled = !h.cofnij.length;
    $("btn-ponow").disabled = !h.ponow.length;
    $("btn-cofnij").title = h.cofnij.length ? "Cofnij: " + h.cofnij[h.cofnij.length - 1].opis + " (Alt+Q)" : "Cofnij zmianę dopowiedzeń albo poprawkę tekstu (Alt+Q)";
    $("btn-ponow").title = h.ponow.length ? "Ponów: " + h.ponow[h.ponow.length - 1].opis + " (Alt+E)" : "Ponów zmianę dopowiedzeń albo poprawkę tekstu (Alt+E)";
  }

  // przewiń do dopowiedzenia (albo do jego akapitu, gdy po cofnięciu zniknęło) i mrugnij nim
  function pokazMiejsceDop(krok) {
    if (krok.tekst) {
      const b = S.bloki.find((x) => x.zakres && x.zakres[0] >= krok.tekst.zakres[0]);
      if (b) { przewinDo(b.el); mrugnij(b.el); }
      return;
    }
    const x = krok.zmiany[0];
    const el = $("tresc").querySelector('.dopowiedzenie[data-id="' + CSS.escape(x.id) + '"]');
    if (el) { przewinDo(el); mrugnij(el); return; }
    const w = x.przed || x.po;
    const k = w ? przypnij(w.d) : null;
    if (k !== null) przewinDo(k < 0 ? S.szczelinaStart : S.bloki[k].el);
  }

  // kosz w kolumnie dopowiedzeń: usuń wszystkie (po potwierdzeniu); cofa to strzałka ← / Alt+Q
  async function usunWszystkieDop() {
    if (!S.sciezka || historiaZajeta) return;
    if (S.edytor) { toast("Najpierw zapisz albo anuluj dopowiedzenie", true); return; }
    const ile = S.dop.dopowiedzenia.length;
    if (!ile) { toast("Ten plik nie ma dopowiedzeń"); return; }
    if (!(await potwierdz("Czy na pewno chcesz usunąć wszystkie swoje dopowiedzenia?",
      "W tym pliku: " + ile + ". Zmianę cofniesz strzałką ← albo Alt+Q."))) return;
    try {
      await zmienDopowiedzenia((s) => { s.dopowiedzenia = []; s.obrazy = {}; }, "*", false, "usunięcie wszystkich dopowiedzeń");
      wstawDopowiedzenia();
      toast("Usunięto wszystkie dopowiedzenia — cofniesz to Alt+Q");
    } catch (e) { toast("Nie udało się usunąć: " + e.message, true); }
  }

  // okno z pytaniem i przyciskami Tak / Nie; domyślnie zaznaczone „Nie”, Esc = Nie
  function potwierdz(pytanie, podpis) {
    return new Promise((ok) => {
      const o = $("potwierdz");
      $("potwierdz-tekst").textContent = pytanie;
      $("potwierdz-podp").textContent = podpis || "";
      o.hidden = false;
      $("potwierdz-nie").focus();
      const koniec = (wynik) => {
        o.hidden = true;
        $("potwierdz-tak").removeEventListener("click", tak);
        $("potwierdz-nie").removeEventListener("click", nie);
        o.removeEventListener("keydown", klawisz);
        o.removeEventListener("click", tlo);
        ok(wynik);
      };
      const tak = () => koniec(true), nie = () => koniec(false);
      const klawisz = (e) => { if (e.key === "Escape") { e.preventDefault(); koniec(false); } };
      const tlo = (e) => { if (e.target === o) koniec(false); };
      $("potwierdz-tak").addEventListener("click", tak);
      $("potwierdz-nie").addEventListener("click", nie);
      o.addEventListener("keydown", klawisz);
      o.addEventListener("click", tlo);
    });
  }

  function mrugnij(el) {
    el.classList.remove("blysk");
    void el.offsetWidth; // od nowa, także przy kolejnym kliknięciu
    el.classList.add("blysk");
    setTimeout(() => el.classList.remove("blysk"), 1300);
  }

  // ------------------------------------------------------------------ lista dopowiedzeń (panel, klawisz R)
  const krotko = (t, n) => { t = norm(String(t || "").replace(/[*_`#>~=[\]]/g, "")); return t.length > n ? t.slice(0, n - 1) + "…" : t; };

  function zbudujListeDop() {
    const lista = $("dop-lista");
    lista.innerHTML = "";
    S.wpisyDop = [];
    const elementy = [...$("tresc").querySelectorAll(".dopowiedzenie[data-id]")];
    $("btn-usun-wszystkie").disabled = !S.dop.dopowiedzenia.length;
    if (!elementy.length) {
      lista.innerHTML = '<div class="spis-pusto">' + (S.dane ? "Ten plik nie ma dopowiedzeń. Dodaj je przyciskiem + między akapitami albo klawiszem N." : "Otwórz plik, żeby zobaczyć jego dopowiedzenia.") + "</div>";
      return;
    }
    elementy.forEach((el, i) => {
      const d = S.dop.dopowiedzenia.find((x) => x.id === el.dataset.id);
      if (!d) return;
      const nieprzypiete = !!el.closest(".nieprzypiete");
      const poz = document.createElement("div");
      poz.className = "dop-poz" + (nieprzypiete ? " nieprzypiete-poz" : "");
      const ile = (d.obrazy || []).filter((o) => S.dop.obrazy[o]).length;
      poz.innerHTML = '<span class="nr"></span><span class="tekst"></span><span class="meta"></span>';
      poz.querySelector(".nr").textContent = i + 1;
      poz.querySelector(".tekst").textContent = krotko(d.tekst, 140) || (ile ? "(sam obrazek)" : "(puste)");
      poz.querySelector(".meta").textContent = (ile ? "▣ " + ile + " · " : "") +
        (nieprzypiete ? "nieprzypięte" : d.po && d.po.hash === "start" ? "na początku pliku" : "po: " + krotko(d.po && d.po.skrot, 70));
      poz.title = krotko(d.tekst, 400);
      poz.addEventListener("click", () => {
        przewinDo(el);
        mrugnij(el);
        if (TELEFON.matches) wysun(null);
      });
      lista.appendChild(poz);
      S.wpisyDop.push({ el, poz });
    });
    zaznaczBiezaceDop();
  }

  // bieżące dopowiedzenie = ostatnie, które minęło linię czytania
  function zaznaczBiezaceDop() {
    if (!S.wpisyDop || !S.wpisyDop.length) return;
    const p = $("przewijak").getBoundingClientRect();
    const linia = p.top + p.height * LINIA_CZYTANIA;
    let biez = null;
    for (const w of S.wpisyDop) if (w.el.getBoundingClientRect().top <= linia) biez = w;
    for (const w of S.wpisyDop) w.poz.classList.toggle("biezacy", w === biez);
    if (biez && biez !== S.biezaceDop) {
      S.biezaceDop = biez;
      const lista = $("dop-lista"), r = biez.poz.getBoundingClientRect(), rl = lista.getBoundingClientRect();
      if (r.top < rl.top || r.bottom > rl.bottom) lista.scrollTop += r.top - rl.top - rl.height / 3;
    }
  }

  const noweId = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  function czytajJakoDataUrl(plik) {
    return new Promise((ok, zle) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = zle; r.readAsDataURL(plik); });
  }

  async function przygotujObraz(plik) {
    if (plik.type === "image/gif" || plik.type === "image/svg+xml") {
      if (plik.size > 8 * 1024 * 1024) throw new Error("obrazek większy niż 8 MB");
      return czytajJakoDataUrl(plik);
    }
    const bmp = await createImageBitmap(plik);
    const skala = Math.min(1, 1600 / bmp.width);
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * skala);
    c.height = Math.round(bmp.height * skala);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return c.toDataURL("image/webp", 0.88);
  }

  function otworzEdytor({ k, d, pliki }) {
    if (!S.sciezka) return;
    if (S.akapit) { toast("Najpierw zapisz albo anuluj poprawkę tekstu", true); S.akapit.ta.focus(); return; }
    if (S.edytor) {
      if (!zamknijEdytor(false)) { S.edytor.ta.focus(); return; }
    }
    stop();
    const ed = document.createElement("div");
    ed.className = "dop-edytor";
    ed.innerHTML = '<div class="dop-naglowek">' + IK_DOP + "<span>" + (d ? "Edycja dopowiedzenia" : "Nowe dopowiedzenie") + "</span></div>" +
      '<textarea placeholder="Dopisz swoje dopowiedzenie… Obrazek wklejasz Ctrl+V albo przeciągasz tutaj."></textarea>' +
      '<div class="uchwyt-wysokosci" title="Przeciągnij w dół albo w górę, żeby zmienić wysokość pola (dwuklik: domyślna)"></div>' +
      '<div class="miniatury"></div>' +
      '<div class="dop-dol"><span class="podp">Ctrl+Enter — zapisz · Esc — anuluj</span>' +
      '<button class="przycisk" data-akcja="obrazek">Dodaj obrazek</button>' +
      '<button class="przycisk" data-akcja="anuluj">Anuluj</button>' +
      '<button class="przycisk glowny" data-akcja="zapisz">Zapisz</button></div>';
    const E = { el: ed, ta: ed.querySelector("textarea"), d, k, obrazy: [], start: "" };
    S.edytor = E;
    if (d) {
      E.ta.value = d.tekst || "";
      for (const id of d.obrazy || []) if (S.dop.obrazy[id]) E.obrazy.push({ id, data: S.dop.obrazy[id] });
      const stary = $("tresc").querySelector('.dopowiedzenie[data-id="' + CSS.escape(d.id) + '"]');
      if (stary) { stary.after(ed); stary.hidden = true; E.stary = stary; }
      else $("tresc").appendChild(ed);
    } else {
      const szczelina = k < 0 ? S.szczelinaStart : S.bloki[k].szczelina;
      szczelina.before(ed);
    }
    E.start = E.ta.value + "|" + E.obrazy.map((o) => o.id).join(",");
    rysujMiniatury();
    document.body.classList.add("edycja");

    ed.addEventListener("paste", (e) => {
      const obrazki = [...(e.clipboardData || {}).items || []].filter((it) => it.kind === "file" && it.type.startsWith("image/")).map((it) => it.getAsFile());
      if (obrazki.length) { e.preventDefault(); dodajObrazy(obrazki); }
    });
    ed.addEventListener("dragover", (e) => { e.preventDefault(); ed.classList.add("upuszczanie"); });
    ed.addEventListener("dragleave", () => ed.classList.remove("upuszczanie"));
    ed.addEventListener("drop", (e) => {
      e.preventDefault();
      ed.classList.remove("upuszczanie");
      const obrazki = [...e.dataTransfer.files].filter((f) => f.type.startsWith("image/"));
      if (obrazki.length) dodajObrazy(obrazki);
    });
    ed.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); zapiszEdytor(); }
      else if (e.key === "Escape") { e.preventDefault(); zamknijEdytor(false); }
    });
    ed.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-akcja]");
      if (!b) return;
      if (b.dataset.akcja === "zapisz") zapiszEdytor();
      else if (b.dataset.akcja === "anuluj") zamknijEdytor(false);
      else if (b.dataset.akcja === "obrazek") $("plik-obrazka").click();
    });
    if (pliki && pliki.length) dodajObrazy(pliki);
    podepnijUchwytWysokosci(E.ta, ed.querySelector(".uchwyt-wysokosci"));
    E.ta.focus();
    const r = ed.getBoundingClientRect(), p = $("przewijak").getBoundingClientRect();
    if (r.bottom > p.bottom - 90 || r.top < p.top) $("przewijak").scrollTop += r.top - p.top - p.height * 0.3;
  }

  // Wysokość pola dopowiedzenia: złap dolną krawędź (uchwyt pod polem) i przeciągnij w dół albo w górę.
  // Czytnik pamięta wybraną wysokość dla kolejnych dopowiedzeń; dwuklik na uchwycie przywraca domyślną.
  const WYS_MIN = 90;
  function podepnijUchwytWysokosci(ta, uchwyt, klucz = "wysokoscDopowiedzenia", domyslna = null) {
    const zapisana = klucz ? LS.get(klucz, 0) : 0;
    if (zapisana >= WYS_MIN) ta.style.height = zapisana + "px";
    uchwyt.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const startY = e.clientY, startH = ta.offsetHeight;
      const maks = () => Math.max(WYS_MIN, Math.round(innerHeight * 0.85));
      uchwyt.classList.add("ciagniety");
      document.body.classList.add("ciagniecie-wysokosci");
      const ruch = (ev) => { ta.style.height = Math.min(maks(), Math.max(WYS_MIN, startH + ev.clientY - startY)) + "px"; };
      const koniec = () => {
        window.removeEventListener("pointermove", ruch);
        window.removeEventListener("pointerup", koniec);
        window.removeEventListener("pointercancel", koniec);
        uchwyt.classList.remove("ciagniety");
        document.body.classList.remove("ciagniecie-wysokosci");
        if (klucz) LS.set(klucz, ta.offsetHeight);
        ta.dataset.recznie = "1";
        ta.focus();
      };
      window.addEventListener("pointermove", ruch);
      window.addEventListener("pointerup", koniec);
      window.addEventListener("pointercancel", koniec);
    });
    uchwyt.addEventListener("dblclick", () => {
      ta.style.height = "";
      delete ta.dataset.recznie;
      if (klucz) LS.set(klucz, 0);
      if (domyslna) domyslna();
      ta.focus();
    });
  }

  // ------------------------------------------------------------------ poprawka akapitu (dwuklik / przytrzymanie palcem)
  // Akapit zamienia się w pole z jego tekstem Markdown: linie pliku S.bloki[k].zakres (z komentarzami %%).
  // Zapis = cały plik z podmienionymi tylko tymi liniami, a reszta pliku (końce linii, właściwości) zostaje bez zmian.
  // Serwer (albo telefon.js) zapisuje tylko wtedy, gdy plik nie zmienił się w międzyczasie, i robi kopię poprzedniej wersji.
  const IK_POPRAWKA = '<svg viewBox="0 0 24 24"><path d="M4 7h10M4 12h7M4 17h5M14.5 19.5l1-3.5 5-5a1.4 1.4 0 0 1 2 2l-5 5z"/></svg>';

  function linieZKoncami(tekst) {
    const wynik = [];
    const re = /\r?\n/g;
    let ostatni = 0, m;
    while ((m = re.exec(tekst))) { wynik.push({ t: tekst.slice(ostatni, m.index), e: m[0] }); ostatni = m.index + m[0].length; }
    wynik.push({ t: tekst.slice(ostatni), e: "" });
    return wynik;
  }

  function podmienLinie(tekst, zakres, nowy) {
    const [a, b] = zakres;
    const linie = linieZKoncami(tekst);
    const koniec = (linie[a] && linie[a].e) || (linie.find((l) => l.e) || { e: "\n" }).e; // końce linii jak w pliku
    const nowe = nowy === "" ? [] : nowy.split("\n").map((t) => ({ t, e: koniec }));
    if (nowe.length && b > a) nowe[nowe.length - 1].e = linie[b - 1].e; // np. ostatnia linia pliku bez końca linii
    const wynik = [...linie.slice(0, a), ...nowe, ...linie.slice(b)];
    return { tekst: wynik.map((l) => l.t + l.e).join(""), zakres: [a, a + nowe.length] };
  }

  // gdzie w nowej wersji pliku są te same linie (najbliżej dawnego miejsca)
  function znajdzLinie(tekst, szukany, okolo) {
    const linie = linieZKoncami(tekst).map((l) => l.t);
    const wzor = szukany.split("\n");
    let najlepszy = null;
    for (let i = 0; i + wzor.length <= linie.length; i++) {
      if (wzor.every((w, j) => linie[i + j] === w) && (najlepszy === null || Math.abs(i - okolo) < Math.abs(najlepszy - okolo))) najlepszy = i;
    }
    return najlepszy === null ? null : [najlepszy, najlepszy + wzor.length];
  }

  // blok, za którym stoją teraz dopowiedzenia poprawionego akapitu: ostatni z jego nowych bloków,
  // a gdy akapit usunięto — poprzedni blok (albo początek pliku)
  function blokPoPoprawce(zakres) {
    const granica = zakres[1] > zakres[0] ? zakres[1] : zakres[0];
    let k = -1;
    S.bloki.forEach((b, i) => { if (b.zakres && b.zakres[0] < granica) k = i; });
    return k;
  }

  const zapiszTekst = (sciezka, tekst, mtime) => api("api/plik?sciezka=" + q(sciezka), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tekst, mtime }),
  });

  function dopasujWysokosc(ta) {
    if (ta.dataset.recznie) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(Math.max(ta.scrollHeight + 4, 64), Math.round(innerHeight * 0.7)) + "px";
  }

  function otworzEdycjeAkapitu(k, slowo) {
    if (!S.dane || !S.bloki[k]) return;
    if (S.edytor) { toast("Najpierw zapisz albo anuluj dopowiedzenie", true); S.edytor.ta.focus(); return; }
    if (S.akapit) {
      if (S.akapit.k === k) { S.akapit.ta.focus(); return; }
      if (!zamknijEdycjeAkapitu(false)) { S.akapit.ta.focus(); return; }
    }
    const b = S.bloki[k];
    if (!b.zakres) { toast("Tego fragmentu nie da się poprawić w czytniku", true); return; }
    stop();
    const linie = linieZKoncami(S.dane.tekst);
    const zakres = b.zakres.slice();
    // markdown-it dolicza do listy pustą linię za nią: zostaje w pliku, żeby lista nie skleiła się z następnym blokiem
    while (zakres[1] > zakres[0] + 1 && !linie[zakres[1] - 1].t.trim()) zakres[1]--;
    const zrodlo = linie.slice(zakres[0], zakres[1]).map((l) => l.t).join("\n");
    const ed = document.createElement("div");
    ed.className = "akapit-edytor";
    ed.innerHTML = '<div class="dop-naglowek">' + IK_POPRAWKA + "<span>Poprawka tekstu</span></div>" +
      '<textarea spellcheck="true" aria-label="Tekst akapitu (Markdown)"></textarea>' +
      '<div class="uchwyt-wysokosci" title="Przeciągnij w dół albo w górę, żeby zmienić wysokość pola (dwuklik: dopasuj do tekstu)"></div>' +
      '<div class="dop-dol"><span class="podp">Ctrl+Enter — zapisz w pliku · Esc — anuluj · Alt+Q cofa</span>' +
      '<button class="przycisk" data-akcja="anuluj">Anuluj</button>' +
      '<button class="przycisk glowny" data-akcja="zapisz">Zapisz w pliku</button></div>';
    const A = { el: ed, ta: ed.querySelector("textarea"), k, zakres, start: zrodlo, przed: S.dane.tekst, blok: b.el };
    A.ta.value = zrodlo;
    b.el.after(ed);
    b.el.hidden = true;
    S.akapit = A;
    document.body.classList.add("edycja");
    dopasujWysokosc(A.ta);
    A.ta.addEventListener("input", () => dopasujWysokosc(A.ta));
    podepnijUchwytWysokosci(A.ta, ed.querySelector(".uchwyt-wysokosci"), null, () => dopasujWysokosc(A.ta));
    A.ta.addEventListener("keydown", (e) => {
      const zapis = (e.key === "Enter" && (e.ctrlKey || e.metaKey)) || ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s");
      if (zapis) { e.preventDefault(); zapiszAkapit(); }
      else if (e.key === "Escape") { e.preventDefault(); zamknijEdycjeAkapitu(false); }
    });
    ed.querySelector('[data-akcja="anuluj"]').addEventListener("click", () => zamknijEdycjeAkapitu(false));
    ed.querySelector('[data-akcja="zapisz"]').addEventListener("click", zapiszAkapit);
    A.ta.focus({ preventScroll: true });
    const poz = slowo ? zrodlo.indexOf(slowo) : -1; // dwuklik zaznaczył słowo: to samo słowo zaznaczone w polu
    if (poz >= 0) A.ta.setSelectionRange(poz, poz + slowo.length); else A.ta.setSelectionRange(zrodlo.length, zrodlo.length);
    const r = ed.getBoundingClientRect(), p = $("przewijak").getBoundingClientRect();
    if (r.bottom > p.bottom - 90 || r.top < p.top) ed.scrollIntoView({ block: "center" });
  }

  function zamknijEdycjeAkapitu(bezPytania) {
    const A = S.akapit;
    if (!A) return true;
    if (!bezPytania && A.ta.value.replace(/\r\n/g, "\n") !== A.start && !confirm("Odrzucić niezapisaną poprawkę tekstu?")) return false;
    A.el.remove();
    A.blok.hidden = false;
    S.akapit = null;
    document.body.classList.remove("edycja");
    if (S.czekaRender) { S.czekaRender = false; renderuj(); }
    return true;
  }

  async function zapiszAkapit() {
    const A = S.akapit;
    if (!A || A.zapisywanie) return;
    const nowy = A.ta.value.replace(/\r\n/g, "\n");
    if (nowy === A.start) { zamknijEdycjeAkapitu(true); return; }
    A.zapisywanie = true;
    const sciezka = S.sciezka;
    let baza = S.dane, wynik = podmienLinie(A.przed, A.zakres, nowy), odp, polaczono = false;
    try {
      try {
        odp = await zapiszTekst(sciezka, wynik.tekst, S.mtime);
      } catch (e) {
        if (!(e.dane && e.dane.konflikt)) throw e;
        // plik zmienił się na dysku w czasie poprawki (np. Claude albo Obsidian): jeśli ten akapit jest tam
        // bez zmian, poprawka trafia do nowej wersji pliku; inne zmiany zostają
        const swiezy = await api("api/plik?sciezka=" + q(sciezka));
        const zakres = znajdzLinie(swiezy.tekst, A.start, A.zakres[0]);
        if (!zakres) {
          let wSchowku = true;
          try { await navigator.clipboard.writeText(nowy); } catch (b) { wSchowku = false; }
          if (!wSchowku) { // bez schowka pole zostaje otwarte, żeby poprawka nie zginęła
            A.zapisywanie = false;
            toast("Ten akapit zmienił się na dysku w czasie poprawki. Skopiuj swoją wersję z pola, kliknij Anuluj i wklej ją ponownie.", true);
            return;
          }
          S.czekaRender = false;
          zamknijEdycjeAkapitu(true);
          S.dane = swiezy;
          S.mtime = swiezy.mtime;
          renderuj();
          toast("Ten akapit zmienił się na dysku w czasie poprawki. Twoja wersja jest w schowku — wklej ją ponownie.", true);
          return;
        }
        baza = swiezy;
        wynik = podmienLinie(swiezy.tekst, zakres, nowy);
        odp = await zapiszTekst(sciezka, wynik.tekst, swiezy.mtime);
        polaczono = true;
      }
    } catch (e) {
      A.zapisywanie = false;
      toast("Nie udało się zapisać poprawki: " + e.message, true);
      return;
    }
    // dopowiedzenia przypięte za tym akapitem (na starym układzie bloków) idą za nim
    const ids = S.dop.dopowiedzenia.filter((d) => przypnij(d) === A.k).map((d) => d.id);
    S.czekaRender = false;
    zamknijEdycjeAkapitu(true);
    S.dane = Object.assign({}, baza, { tekst: wynik.tekst, mtime: odp.mtime });
    S.mtime = odp.mtime;
    renderuj();
    let zmiany = [];
    if (ids.length) {
      const k = blokPoPoprawce(wynik.zakres);
      try { zmiany = await zmienDopowiedzenia((s) => { for (const d of s.dopowiedzenia) if (ids.includes(d.id)) d.po = kotwica(k); }, ids, true); }
      catch (e) { toast("Poprawka zapisana, ale dopowiedzenia nie przesunęły się za akapitem: " + e.message, true); }
      wstawDopowiedzenia();
    }
    const h = historia();
    h.cofnij.push({ tekst: { przed: baza.tekst, po: wynik.tekst, zakres: wynik.zakres }, zmiany, opis: "poprawka tekstu" });
    h.ponow = [];
    odswiezPrzyciskiHistorii();
    toast(odp.kopia ? "Zapisano w kopii w telefonie. Oryginał (np. na Dysku Google) jest bez zmian — zabierzesz go przez Zapisz jako."
      : polaczono ? "Zapisano. Plik zmienił się w międzyczasie, więc poprawka trafiła do jego nowej wersji."
        : "Zapisano poprawkę w pliku (Alt+Q cofa)");
  }

  function rysujMiniatury() {
    const E = S.edytor;
    if (!E) return;
    const m = E.el.querySelector(".miniatury");
    m.innerHTML = "";
    E.obrazy.forEach((o, i) => {
      const w = document.createElement("div");
      w.className = "miniatura";
      w.innerHTML = '<img alt=""><button title="Usuń obrazek">✕</button>';
      w.querySelector("img").src = o.data;
      w.querySelector("button").addEventListener("click", () => { E.obrazy.splice(i, 1); rysujMiniatury(); E.ta.focus(); });
      m.appendChild(w);
    });
  }

  async function dodajObrazy(pliki) {
    const E = S.edytor;
    if (!E) return;
    for (const f of pliki) {
      try { E.obrazy.push({ id: noweId("o"), data: await przygotujObraz(f) }); }
      catch (e) { toast("Nie udało się dodać obrazka: " + e.message, true); }
    }
    rysujMiniatury();
    E.ta.focus();
  }

  function zamknijEdytor(bezPytania) {
    const E = S.edytor;
    if (!E) return true;
    const zmieniony = E.ta.value + "|" + E.obrazy.map((o) => o.id).join(",") !== E.start;
    if (!bezPytania && zmieniony && !confirm("Odrzucić niezapisane dopowiedzenie?")) return false;
    E.el.remove();
    if (E.stary) E.stary.hidden = false;
    S.edytor = null;
    document.body.classList.remove("edycja");
    if (S.czekaRender) { S.czekaRender = false; renderuj(); }
    return true;
  }

  async function zapiszEdytor() {
    const E = S.edytor;
    if (!E || E.zapisywanie) return;
    const tekst = E.ta.value.replace(/\s+$/, "");
    if (!tekst.trim() && !E.obrazy.length) {
      if (E.d) { zamknijEdytor(true); return usunDopowiedzenie(E.d.id); }
      return zamknijEdytor(true);
    }
    E.zapisywanie = true;
    const teraz = new Date().toISOString();
    const idDop = E.d ? E.d.id : noweId("d");
    try {
      await zmienDopowiedzenia((stan) => {
        const ids = E.obrazy.map((o) => o.id);
        for (const o of E.obrazy) stan.obrazy[o.id] = o.data;
        const istniejacy = E.d && stan.dopowiedzenia.find((x) => x.id === E.d.id);
        if (istniejacy) {
          for (const id of istniejacy.obrazy || []) if (!ids.includes(id)) delete stan.obrazy[id];
          istniejacy.tekst = tekst;
          istniejacy.obrazy = ids;
          istniejacy.zmieniono = teraz;
        } else {
          stan.dopowiedzenia.push({ id: idDop, tekst, obrazy: ids, po: E.d ? E.d.po : kotwica(E.k), utworzono: E.d ? E.d.utworzono || teraz : teraz });
        }
      }, idDop);
    } catch (e) {
      E.zapisywanie = false;
      toast("Nie udało się zapisać: " + e.message, true);
      return;
    }
    zamknijEdytor(true);
    wstawDopowiedzenia();
    toast("Zapisano dopowiedzenie");
  }

  async function usunDopowiedzenie(id) {
    try {
      await zmienDopowiedzenia((stan) => {
        const d = stan.dopowiedzenia.find((x) => x.id === id);
        if (!d) return;
        for (const o of d.obrazy || []) delete stan.obrazy[o];
        stan.dopowiedzenia = stan.dopowiedzenia.filter((x) => x.id !== id);
      }, id);
      wstawDopowiedzenia();
      toast("Usunięto dopowiedzenie");
    } catch (e) { toast("Nie udało się usunąć: " + e.message, true); }
  }

  // ------------------------------------------------------------------ autoprzewijanie
  const P = { gra: false, poziom: LS.get("poziom", 6), pozycja: 0, ustawione: -1, ostatni: 0 };
  const pikseleNaSekunde = (poziom) => 3 * Math.pow(1.25, poziom - 1);

  function klatka(t) {
    if (!P.gra) return;
    const el = $("przewijak");
    const dt = Math.min(0.5, (t - P.ostatni) / 1000); // limit chroni przed skokiem po uśpieniu okna
    P.ostatni = t;
    if (Math.abs(el.scrollTop - P.ustawione) > 2) P.pozycja = el.scrollTop; // ktoś przewinął kółkiem
    const max = el.scrollHeight - el.clientHeight;
    P.pozycja += pikseleNaSekunde(P.poziom) * dt;
    if (P.pozycja >= max) { el.scrollTop = max; stop(); toast("Koniec pliku"); return; }
    el.scrollTop = P.pozycja;
    P.ustawione = el.scrollTop;
    requestAnimationFrame(klatka);
  }

  function start() {
    if (P.gra || !S.dane || S.edytor) return;
    const el = $("przewijak");
    if (el.scrollTop >= el.scrollHeight - el.clientHeight - 2) { toast("To już koniec pliku — Home wraca na początek"); return; }
    P.gra = true;
    P.pozycja = el.scrollTop;
    P.ustawione = el.scrollTop;
    P.ostatni = performance.now();
    document.body.classList.add("gra");
    pokazLinieCzytania();
    uspokojWkrotce();
    requestAnimationFrame(klatka);
  }

  function stop() {
    P.gra = false;
    document.body.classList.remove("gra", "spokoj");
    $("linia-czytania").hidden = true;
  }

  const przelaczGranie = () => (P.gra ? stop() : start());

  function ustawPoziom(n) {
    P.poziom = Math.max(1, Math.min(20, n));
    LS.set("poziom", P.poziom);
    $("suwak").value = P.poziom;
    $("wartosc").textContent = P.poziom;
    if (P.gra) uspokojWkrotce(); // pokaż na chwilę przygaszony pasek z nowym tempem
    aktualizujInfo();
  }

  function aktualizujInfo() {
    const el = $("przewijak");
    const v = pikseleNaSekunde(P.poziom);
    // wysokość samego tekstu (bez dolnego marginesu i właściwości), żeby tempo słów/min było rzetelne
    const pierwszy = S.bloki[0], ostatni = S.bloki[S.bloki.length - 1];
    const wysokosc = pierwszy ? Math.max(1, ostatni.el.offsetTop + ostatni.el.offsetHeight - pierwszy.el.offsetTop) : 1;
    const tempo = S.slowa ? Math.round((v * S.slowa) / wysokosc * 60) : 0;
    $("info-tempo").textContent = tempo ? "≈ " + tempo + " słów/min" : "";
    const zostalo = Math.max(0, el.scrollHeight - el.clientHeight - el.scrollTop) / v;
    const min = Math.floor(zostalo / 60), s = Math.floor(zostalo % 60);
    $("info-czas").textContent = S.dane ? "do końca " + (min >= 60 ? Math.floor(min / 60) + " h " + (min % 60) + " min" : min + ":" + String(s).padStart(2, "0")) : "";
    const max = el.scrollHeight - el.clientHeight;
    $("postep").style.width = max > 0 ? (el.scrollTop / max) * 100 + "%" : "0";
  }

  let czasSpokoju = 0;
  function uspokojWkrotce() {
    document.body.classList.remove("spokoj");
    clearTimeout(czasSpokoju);
    if (P.gra) czasSpokoju = setTimeout(() => P.gra && document.body.classList.add("spokoj"), 2500);
  }

  function pokazLinieCzytania() {
    const l = $("linia-czytania");
    if (!P.gra || !LS.get("liniaCzytania", false)) { l.hidden = true; return; }
    const r = $("przewijak").getBoundingClientRect();
    l.style.top = r.height * LINIA_CZYTANIA + "px";
    l.hidden = false;
  }

  // ------------------------------------------------------------------ ustawienia wyglądu
  function ustawRozmiar(px) {
    const poz = zapamietajPozycje();
    const r = Math.max(13, Math.min(34, px));
    LS.set("rozmiar", r);
    document.documentElement.style.setProperty("--rozmiar", r + "px");
    $("rozmiar").textContent = r;
    przywrocPozycje(poz);
    aktualizujInfo();
  }

  function ustawSzerokosc(w) {
    const poz = zapamietajPozycje();
    LS.set("szerokosc", w);
    document.documentElement.style.setProperty("--kolumna", w ? w + "px" : "100%");
    for (const b of $("szerokosci").children) b.classList.toggle("wybrany", Number(b.dataset.w) === w);
    przywrocPozycje(poz);
    aktualizujInfo();
  }

  function przelaczMotyw() {
    const jasny = document.documentElement.dataset.motyw !== "jasny";
    document.documentElement.dataset.motyw = jasny ? "jasny" : "ciemny";
    try { localStorage.setItem("czytnik.motyw", jasny ? "jasny" : "ciemny"); } catch (e) { /* nic */ }
  }

  function przelaczPanel(klasa, przycisk) {
    if (TELEFON.matches) { wysun({ "bez-spisu": "spis", "bez-dop": "dop", "bez-drzewa": "drzewo", "bez-ulub": "drzewo" }[klasa]); return; }
    const ukryty = document.body.classList.toggle(klasa);
    LS.set(klasa, ukryty);
    $(przycisk).classList.toggle("wlaczony", !ukryty);
  }

  // Na telefonie spis i pliki wysuwają się nad tekstem (jeden naraz) i nie są zapamiętywane.
  function wysun(ktory) {
    const nowy = ktory && document.body.dataset.wysuniety !== ktory ? ktory : "";
    if (nowy) document.body.dataset.wysuniety = nowy; else delete document.body.dataset.wysuniety;
    $("btn-spis").classList.toggle("wlaczony", nowy === "spis");
    $("btn-dop").classList.toggle("wlaczony", nowy === "dop");
    $("btn-drzewo").classList.toggle("wlaczony", nowy === "drzewo");
  }

  // Klawisze E / R: w trybie skupienia panel ma się pokazać (wyjście ze skupienia), poza nim przełączyć.
  function panelKlawiszem(klasa, przycisk) {
    if (document.body.classList.contains("skupienie")) {
      document.body.classList.remove("skupienie");
      if (document.body.classList.contains(klasa)) przelaczPanel(klasa, przycisk);
    } else przelaczPanel(klasa, przycisk);
  }

  // ------------------------------------------------------------------ zapisz jako (.md z dopowiedzeniami albo PDF)
  // .md: tekst źródłowy (z frontmatterem) + każde dopowiedzenie jako ramka [!dopowiedzenie] za swoim akapitem,
  // obrazki w środku pliku (data:). Nieprzypięte na końcu. Oryginał i .dopowiedzenia.json zostają bez zmian.
  function ramkaDopowiedzenia(d) {
    const l = ["> [!dopowiedzenie] Dopowiedzenie"];
    for (const w of String(d.tekst || "").replace(/\r\n/g, "\n").split("\n")) l.push(w ? "> " + w : ">");
    for (const id of d.obrazy || []) {
      if (!S.dop.obrazy[id]) continue;
      l.push(">", "> ![obrazek z dopowiedzenia](" + S.dop.obrazy[id] + ")");
    }
    return l.join("\n");
  }

  function zlozMarkdown() {
    const tekst = S.dane.tekst.replace(/\r\n/g, "\n");
    const { cialo } = rozdzielFrontmatter(tekst);
    const naglowek = tekst.slice(0, tekst.length - cialo.length);
    const linie = S.zrodloRender.split("\n");
    const pod = new Map(), nieprzypiete = [];
    const posortowane = [...S.dop.dopowiedzenia].sort((a, b) => String(a.utworzono || "").localeCompare(String(b.utworzono || "")));
    for (const d of posortowane) {
      const k = przypnij(d);
      if (k === null) nieprzypiete.push(d);
      else { if (!pod.has(k)) pod.set(k, []); pod.get(k).push(d); }
    }
    const ramki = (lista) => lista.map(ramkaDopowiedzenia).join("\n\n");
    let wynik = naglowek, poprzedni = 0, poRamce = false;
    if (pod.has(-1)) { wynik += (naglowek ? "\n" : "") + ramki(pod.get(-1)) + "\n\n"; poRamce = true; }
    S.konce.forEach((koniec, k) => {
      if (!pod.has(k) || koniec <= poprzedni) return;
      let kawalek = linie.slice(poprzedni, koniec).join("\n").replace(/\n+$/, "");
      if (poRamce) kawalek = kawalek.replace(/^\n+/, "");
      wynik += kawalek + "\n\n" + ramki(pod.get(k)) + "\n\n";
      poprzedni = koniec;
      poRamce = true;
    });
    let reszta = linie.slice(poprzedni).join("\n");
    if (poRamce) reszta = reszta.replace(/^\n+/, "");
    wynik += reszta;
    if (nieprzypiete.length) wynik = wynik.replace(/\n*$/, "\n\n") + "## Nieprzypięte dopowiedzenia\n\n" + ramki(nieprzypiete) + "\n";
    return wynik;
  }

  const bezpiecznaNazwa = (n) => String(n || "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().replace(/\.(md|pdf)$/i, "").slice(0, 150);
  let formatZapisu = LS.get("formatZapisu", "md");

  function pokazZapis() {
    if (!S.dane) { toast("Najpierw otwórz plik", true); return; }
    const o = $("okno-zapisz");
    if (o.hidden) {
      $("zapisz-nazwa").value = / \(z dopowiedzeniami\)$/.test(S.dane.nazwa) ? S.dane.nazwa : S.dane.nazwa + " (z dopowiedzeniami)";
      ustawFormat(formatZapisu);
    }
    przelaczOkienko("okno-zapisz");
    if (!o.hidden && !TELEFON.matches) { $("zapisz-nazwa").focus(); $("zapisz-nazwa").select(); }
  }

  function ustawFormat(f) {
    formatZapisu = f === "pdf" ? "pdf" : "md";
    LS.set("formatZapisu", formatZapisu);
    for (const b of $("zapisz-format").children) b.classList.toggle("wybrany", b.dataset.f === formatZapisu);
    $("zapisz-opis").textContent = formatZapisu === "md"
      ? "Nowy plik .md: treść z dopowiedzeniami w ramkach, obrazki w środku pliku. Oryginał i jego dopowiedzenia zostają bez zmian."
      : "PDF z tekstem, dopowiedzeniami i obrazkami, w obecnym motywie." + (OKNO ? "" : " Otworzy się okno drukowania — wybierz „Zapisz jako PDF”.");
  }

  function pobierzPlik(nazwa, tresc, typ) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([tresc], { type: typ }));
    a.download = nazwa;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  async function zapiszMd(nazwa, nadpisz) {
    const tresc = zlozMarkdown();
    let odp;
    try {
      odp = await api("api/zapisz-jako" + (nadpisz ? "?nadpisz=1" : ""), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nazwa: nazwa + ".md", tresc, obok: S.sciezka }),
      });
    } catch (e) {
      if (e.status === 409 && e.dane && e.dane.istnieje) {
        if (confirm("Plik „" + nazwa + ".md” już jest. Nadpisać go?")) return zapiszMd(nazwa, true);
        return;
      }
      toast("Nie udało się zapisać: " + e.message, true);
      return;
    }
    if (odp.pobierz) pobierzPlik(nazwa + ".md", tresc, "text/markdown");
    if (odp.anulowano) return;
    toast(odp.pobierz ? "Zapisano „" + nazwa + ".md” w Pobranych" : "Zapisano: " + (odp.plik || nazwa + ".md"));
    if (odp.wVaulcie || odp.pobierz) wczytajDrzewo(true);
  }

  // PDF: obrazki ładowane leniwie trzeba wczytać przed drukiem, a marginesy strony (@page) dostają
  // kolor tła motywu — inaczej Chromium maluje je własnym kolorem.
  async function przygotujDruk() {
    let styl = $("styl-druku");
    if (!styl) { styl = document.createElement("style"); styl.id = "styl-druku"; document.head.appendChild(styl); }
    styl.textContent = "@page { background: " + getComputedStyle(document.documentElement).getPropertyValue("--tlo").trim() + "; }";
    const obrazy = [...$("tresc").querySelectorAll("img")];
    for (const img of obrazy) img.loading = "eager";
    await Promise.all(obrazy.map((img) => (img.complete ? null : img.decode().catch(() => null))));
  }

  let czekaPdf = null;
  async function zapiszPdf(nazwa) {
    await przygotujDruk();
    if (OKNO) {
      OKNO.postMessage("pdf:" + (S.dane.katalog || "") + "|" + nazwa + ".pdf");
      czekaPdf = nazwa;
      return;
    }
    const tytul = document.title;
    document.title = nazwa; // przeglądarka podpowiada tę nazwę pliku PDF
    window.print();
    document.title = tytul;
  }

  function odpowiedzPdf(w) {
    if (w === "pdf:anulowano") return;
    if (w.startsWith("pdf:ok:")) toast("Zapisano PDF: " + w.slice(7));
    else toast("Nie udało się zapisać PDF" + (w.startsWith("pdf:blad:") ? ": " + w.slice(9) : ""), true);
    czekaPdf = null;
  }

  function zapisz() {
    const nazwa = bezpiecznaNazwa($("zapisz-nazwa").value) || S.dane.nazwa + " (z dopowiedzeniami)";
    $("okno-zapisz").hidden = true;
    if (S.edytor && !zamknijEdytor(false)) return;
    if (S.akapit && !zamknijEdycjeAkapitu(false)) return;
    if (formatZapisu === "pdf") zapiszPdf(nazwa); else zapiszMd(nazwa, false);
  }

  // ------------------------------------------------------------------ oko: niewidoczne w nagraniu
  // Działa tylko we własnym oknie czytnika (CzytnikMD.exe z WebView2), które ukrywa się przed
  // przechwytywaniem ekranu (SetWindowDisplayAffinity). W zwykłej przeglądarce przycisku nie ma.
  const OKNO = window.chrome && window.chrome.webview;
  let stanOka = null;

  function podlaczOko() {
    if (!OKNO) return;
    $("btn-oko").hidden = false;
    OKNO.addEventListener("message", (e) => {
      const w = String(e.data || "");
      if (w.startsWith("ukrycie:")) pokazOko(w.slice(8));
      else if (w.startsWith("pdf:")) odpowiedzPdf(w);
    });
    $("btn-oko").addEventListener("click", () => {
      OKNO.postMessage(stanOka === "ukryte" || stanOka === "czarne" ? "ukryj:0" : "ukryj:1");
    });
    OKNO.postMessage("stan");
  }

  function pokazOko(stan) {
    const poprzedni = stanOka;
    stanOka = stan;
    const wlaczone = stan === "ukryte" || stan === "czarne";
    $("btn-oko").classList.toggle("aktywne", wlaczone);
    $("btn-oko").title = wlaczone
      ? "Okno niewidoczne w nagraniu (kliknij, żeby pokazać)"
      : "Ukryj okno przed nagrywaniem ekranu (np. OBS)";
    $("znacznik-ukrycia").hidden = !wlaczone;
    if (poprzedni === null || poprzedni === stan) return;
    if (stan === "ukryte") toast("Okno niewidoczne w nagraniu — Ty widzisz je normalnie");
    else if (stan === "czarne") toast("W nagraniu okno będzie czarnym prostokątem (starszy Windows)");
    else if (stan === "blad") toast("Nie udało się ukryć okna przed nagrywaniem", true);
    else toast("Okno znowu widoczne w nagraniu");
  }

  function przelaczOkienko(id) {
    for (const o of document.querySelectorAll(".okienko")) if (o.id !== id) o.hidden = true;
    $(id).hidden = !$(id).hidden;
  }

  // Dokąd prowadzi link [[...]] albo względny link do pliku .md w tekście:
  // {sciezka, naglowek} — inny plik; {naglowek} — nagłówek w tym pliku; {brak} — nie ma pliku; {blad} — nie .md
  function celLinku(a) {
    if (a.classList.contains("wikilink")) {
      const [plik, nagl] = a.dataset.cel.split("#");
      if (!plik) return { naglowek: nagl || "" };
      const cel = znajdzNotatke(plik);
      return cel ? { sciezka: cel, naglowek: nagl } : { brak: plik };
    }
    const [plik, nagl] = a.dataset.wzgledny.split("#");
    if (!/\.md$/i.test(plik)) return { blad: "Ten czytnik otwiera tylko pliki .md" };
    const czesci = (folderBiezacy() + plik).split("/");
    const wynik = [];
    for (const c of czesci) { if (c === "..") wynik.pop(); else if (c && c !== ".") wynik.push(c); }
    return { sciezka: wynik.join("/"), naglowek: nagl };
  }

  // nowa = w nowej karcie
  function otworzLink(a, nowa) {
    const c = celLinku(a);
    if (c.sciezka) otworzWKarcie(c.sciezka, nowa, c.naglowek);
    else if (c.brak) toast("Nie ma takiego pliku: " + c.brak, true);
    else if (c.blad) toast(c.blad, true);
    else { const h = znajdzNaglowek(c.naglowek); if (h) przewinDo(h); }
  }

  // ------------------------------------------------------------------ zdarzenia
  function podlacz() {
    $("btn-graj").addEventListener("click", przelaczGranie);
    $("btn-dopisz").addEventListener("click", () => otworzEdytor({ k: blokCzytania() }));
    $("btn-wolniej").addEventListener("click", () => ustawPoziom(P.poziom - 1));
    $("btn-szybciej").addEventListener("click", () => ustawPoziom(P.poziom + 1));
    $("suwak").addEventListener("input", (e) => ustawPoziom(Number(e.target.value)));
    $("btn-motyw").addEventListener("click", przelaczMotyw);
    podlaczOko();
    $("btn-spis").addEventListener("click", () => przelaczPanel("bez-spisu", "btn-spis"));
    $("btn-drzewo").addEventListener("click", () => przelaczPanel("bez-drzewa", "btn-drzewo"));
    $("btn-dop").addEventListener("click", () => przelaczPanel("bez-dop", "btn-dop"));
    $("btn-ulub").addEventListener("click", () => przelaczPanel("bez-ulub", "btn-ulub"));
    $("zwin-ulub").addEventListener("click", () => przelaczPanel("bez-ulub", "btn-ulub"));
    $("btn-ulub-folder").addEventListener("click", (e) => { e.stopPropagation(); nowyFolderUlub(); });
    $("btn-ulub-dodaj").addEventListener("click", () => { if (S.sciezka) dodajDoUlubionych(S.sciezka, null); else toast("Najpierw otwórz plik", true); });
    $("btn-serce").addEventListener("click", przelaczUlubiony);
    celUpuszczenia($("ulub"), null);
    $("zwin-dop").addEventListener("click", () => przelaczPanel("bez-dop", "btn-dop"));
    $("btn-cofnij").addEventListener("click", () => krokHistorii(true));
    $("btn-usun-wszystkie").addEventListener("click", (e) => { e.stopPropagation(); usunWszystkieDop(); });
    $("btn-ponow").addEventListener("click", () => krokHistorii(false));
    $("zwin-spis").addEventListener("click", () => przelaczPanel("bez-spisu", "btn-spis"));
    $("zwin-drzewo").addEventListener("click", () => przelaczPanel("bez-drzewa", "btn-drzewo"));
    $("btn-ustawienia").addEventListener("click", (e) => { e.stopPropagation(); przelaczOkienko("okno-ustawienia"); });
    $("btn-pomoc").addEventListener("click", (e) => { e.stopPropagation(); przelaczOkienko("okno-pomoc"); });
    $("btn-zapisz").addEventListener("click", (e) => { e.stopPropagation(); pokazZapis(); });
    for (const b of $("zapisz-format").children) b.addEventListener("click", () => ustawFormat(b.dataset.f));
    $("zapisz-ok").addEventListener("click", zapisz);
    $("zapisz-nazwa").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); zapisz(); } else if (e.key === "Escape") $("okno-zapisz").hidden = true; });
    $("btn-mniejszy").addEventListener("click", () => ustawRozmiar(LS.get("rozmiar", 17) - 1));
    $("btn-wiekszy").addEventListener("click", () => ustawRozmiar(LS.get("rozmiar", 17) + 1));
    for (const b of $("szerokosci").children) b.addEventListener("click", () => ustawSzerokosc(Number(b.dataset.w)));
    $("chk-linie").addEventListener("change", (e) => { LS.set("linie", e.target.checked); md.set({ breaks: e.target.checked }); renderuj(); });
    $("chk-linia").addEventListener("change", (e) => { LS.set("liniaCzytania", e.target.checked); pokazLinieCzytania(); });
    $("btn-otworz").addEventListener("click", async (e) => {
      if (window.CzytnikTelefon) { e.stopPropagation(); window.CzytnikTelefon.otworz(); return; }
      e.stopPropagation();
      if ($("menu-pliku").hidden) pokazMenuOtwierania(); else schowajMenuPliku();
    });
    $("btn-zmien-folder").addEventListener("click", (e) => { e.stopPropagation(); $("okno-ustawienia").hidden = true; wybierzFolder(); });
    if (window.CzytnikTelefon) $("wiersz-folder").hidden = true; // telefon: folder w menu „Otwórz”
    $("filtr").addEventListener("input", rysujDrzewo);
    $("filtr").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { const pierwszy = $("drzewo-lista").querySelector(".wezel.plik"); if (pierwszy) pierwszy.click(); }
      if (e.key === "Escape") { e.target.value = ""; rysujDrzewo(); e.target.blur(); }
    });
    $("plik-obrazka").addEventListener("change", (e) => { dodajObrazy([...e.target.files]); e.target.value = ""; });
    $("podglad").addEventListener("click", () => { $("podglad").hidden = true; });

    document.addEventListener("click", (e) => {
      if (!e.target.closest(".okienko")) for (const o of document.querySelectorAll(".okienko")) o.hidden = true;
      // telefon: stuknięcie obok wysuniętego panelu chowa go
      if (document.body.dataset.wysuniety && !e.target.closest(".spis, .drzewo, .dop-panel, .narzedzia")) wysun(null);
    });

    const przewijak = $("przewijak");
    let ramka = 0;
    przewijak.addEventListener("scroll", () => {
      if (ramka) return;
      ramka = requestAnimationFrame(() => { ramka = 0; zaznaczBiezacyNaglowek(); zaznaczBiezaceDop(); aktualizujInfo(); zapiszPozycjeWkrotce(); });
    }, { passive: true });

    $("tresc").addEventListener("click", (e) => {
      const plus = e.target.closest(".szczelina .strefa");
      if (plus) { otworzEdytor({ k: Number(plus.parentElement.dataset.k) }); return; }
      const akcja = e.target.closest(".dopowiedzenie button[data-akcja]");
      if (akcja) {
        const id = akcja.closest(".dopowiedzenie").dataset.id;
        const d = S.dop.dopowiedzenia.find((x) => x.id === id);
        if (!d) return;
        if (akcja.dataset.akcja === "edytuj") otworzEdytor({ d });
        else if (confirm("Usunąć to dopowiedzenie?")) usunDopowiedzenie(id);
        return;
      }
      const tytul = e.target.closest(".callout.zwijany > .callout-tytul");
      if (tytul) { tytul.parentElement.classList.toggle("zwiniety"); return; }
      const img = e.target.closest(".tresc img");
      if (img && !e.target.closest(".dop-edytor")) { $("podglad-img").src = img.src; $("podglad").hidden = false; return; }
      const a = e.target.closest("a");
      if (!a) return;
      if (a.classList.contains("wikilink") || a.dataset.wzgledny) {
        e.preventDefault();
        otworzLink(a, e.ctrlKey || e.metaKey);
      } else if ((a.getAttribute("href") || "").startsWith("#")) {
        e.preventDefault();
        const h = document.getElementById(a.getAttribute("href").slice(1)) || znajdzNaglowek(decodeURIComponent(a.getAttribute("href").slice(1)));
        if (h) przewinDo(h);
      }
    });

    // środkowy przycisk na linku do pliku = nowa karta (a nie okno przeglądarki)
    $("tresc").addEventListener("auxclick", (e) => {
      const a = e.button === 1 && e.target.closest("a.wikilink, a[data-wzgledny]");
      if (a) { e.preventDefault(); otworzLink(a, true); }
    });

    // prawy przycisk na linku do pliku w tekście: to samo menu co na pliku w liście
    // (link do nagłówka w tym pliku i link do pliku innego niż .md zostają przy zwykłym menu)
    $("tresc").addEventListener("contextmenu", (e) => {
      const a = e.target.closest("a.wikilink, a[data-wzgledny]");
      if (!a || TELEFON.matches) return;
      const c = celLinku(a);
      if (!c.sciezka && !c.brak) return;
      e.preventDefault();
      if (c.brak) pokazMenu(e.clientX, e.clientY, [{ podpis: "Nie ma takiego pliku: " + c.brak }]);
      else pokazMenuPliku(e.clientX, e.clientY, c.sciezka, c.naglowek);
    });

    // poprawka akapitu: dwuklik na komputerze, przytrzymanie palcem na telefonie
    const blokDoPoprawki = (cel) => {
      if (!(cel instanceof Element) || cel.closest("a, img, button, input, textarea, .dopowiedzenie, .dop-edytor, .akapit-edytor, .szczelina, .callout.zwijany > .callout-tytul, .nieprzypiete")) return null;
      return cel.closest("#tresc .blok");
    };
    $("tresc").addEventListener("dblclick", (e) => {
      if (TELEFON.matches) return;
      const blok = blokDoPoprawki(e.target);
      if (!blok) return;
      const slowo = String(window.getSelection() || "").trim();
      window.getSelection().removeAllRanges();
      otworzEdycjeAkapitu(Number(blok.dataset.b), slowo);
    });
    $("tresc").addEventListener("contextmenu", (e) => {
      if (!TELEFON.matches) return;
      const blok = blokDoPoprawki(e.target);
      if (!blok) return;
      e.preventDefault();
      window.getSelection().removeAllRanges();
      otworzEdycjeAkapitu(Number(blok.dataset.b), "");
    });

    // menu prawego przycisku: zamyka je kliknięcie obok, przewinięcie, utrata okna
    document.addEventListener("mousedown", (e) => { if (!e.target.closest("#menu-pliku, #btn-otworz")) schowajMenuPliku(); });
    $("drzewo-lista").addEventListener("scroll", schowajMenuPliku, { passive: true });
    $("ulub-lista").addEventListener("scroll", schowajMenuPliku, { passive: true });
    window.addEventListener("blur", schowajMenuPliku);
    window.addEventListener("resize", schowajMenuPliku);

    document.addEventListener("mousemove", uspokojWkrotce, { passive: true });
    window.addEventListener("resize", () => { pokazLinieCzytania(); aktualizujInfo(); });
    window.addEventListener("hashchange", otworzZHasha);

    document.addEventListener("paste", (e) => {
      if (S.edytor || (e.target instanceof Element && e.target.closest("input, textarea"))) return;
      const obrazki = [...(e.clipboardData || {}).items || []].filter((it) => it.kind === "file" && it.type.startsWith("image/")).map((it) => it.getAsFile());
      if (!obrazki.length || !S.sciezka) return;
      e.preventDefault();
      otworzEdytor({ k: blokCzytania(), pliki: obrazki });
    });

    document.addEventListener("keydown", (e) => {
      if (!$("potwierdz").hidden) return; // okno Tak / Nie obsługuje własne klawisze
      if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]")) return;
      if (e.ctrlKey || e.metaKey || e.altKey) {
        if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s") { e.preventDefault(); pokazZapis(); return; }
        if (e.ctrlKey && e.key === "Tab") { e.preventDefault(); nastepnaKarta(e.shiftKey ? -1 : 1); return; }
        if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === "KeyQ" || e.code === "KeyE")) { e.preventDefault(); krokHistorii(e.code === "KeyQ"); return; }
        if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "w") { e.preventDefault(); zamknijKarte(K.akt); return; }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
          e.preventDefault();
          if (document.body.classList.contains("bez-drzewa")) przelaczPanel("bez-drzewa", "btn-drzewo");
          document.body.classList.remove("skupienie");
          $("filtr").focus();
          $("filtr").select();
        }
        return;
      }
      const k = e.key;
      let obsluzony = true;
      if (k === " " || k === "Spacebar") przelaczGranie();
      else if (k === "ArrowUp") ustawPoziom(P.poziom + 1);
      else if (k === "ArrowDown") ustawPoziom(P.poziom - 1);
      // → / ← zmieniają tempo tylko w trakcie przewijania (bez zatrzymywania); gdy tekst stoi, działają zwyczajnie
      else if (k === "ArrowRight" && P.gra) ustawPoziom(P.poziom + 1);
      else if (k === "ArrowLeft" && P.gra) ustawPoziom(P.poziom - 1);
      else if (k === "+" || k === "=") ustawRozmiar(LS.get("rozmiar", 17) + 1);
      else if (k === "-" || k === "_") ustawRozmiar(LS.get("rozmiar", 17) - 1);
      else if (k === "f" || k === "F") document.body.classList.toggle("skupienie");
      else if (k === "p" || k === "P") przelaczMotyw();
      else if (k === "e" || k === "E") panelKlawiszem("bez-spisu", "btn-spis");
      else if (k === "r" || k === "R") panelKlawiszem("bez-dop", "btn-dop");
      else if (k === "t" || k === "T") panelKlawiszem("bez-drzewa", "btn-drzewo");
      else if (k === "y" || k === "Y") panelKlawiszem("bez-ulub", "btn-ulub");
      else if (k === "n" || k === "N") otworzEdytor({ k: blokCzytania() });
      else if (k === "?") przelaczOkienko("okno-pomoc");
      else if (k === "Home") { $("przewijak").scrollTop = 0; P.pozycja = 0; }
      else if (k === "End") { const p = $("przewijak"); p.scrollTop = p.scrollHeight; }
      else if (k === "Escape") {
        if (!$("menu-pliku").hidden) schowajMenuPliku();
        else if (!$("podglad").hidden) $("podglad").hidden = true;
        else if ([...document.querySelectorAll(".okienko")].some((o) => !o.hidden)) for (const o of document.querySelectorAll(".okienko")) o.hidden = true;
        else if (document.body.classList.contains("skupienie")) document.body.classList.remove("skupienie");
        else obsluzony = false;
      } else obsluzony = false;
      if (obsluzony) e.preventDefault();
    });

    window.addEventListener("beforeunload", (e) => {
      zapiszPozycjeTeraz();
      if (S.edytor && S.edytor.ta.value + "|" + S.edytor.obrazy.map((o) => o.id).join(",") !== S.edytor.start) { e.preventDefault(); e.returnValue = ""; }
      if (S.akapit && S.akapit.ta.value.replace(/\r\n/g, "\n") !== S.akapit.start) { e.preventDefault(); e.returnValue = ""; }
    });
  }

  // ------------------------------------------------------------------ start
  function init() {
    ustawPoziom(P.poziom);
    ustawRozmiar(LS.get("rozmiar", 17));
    ustawSzerokosc(LS.get("szerokosc", 760));
    $("chk-linie").checked = LS.get("linie", false);
    $("chk-linia").checked = LS.get("liniaCzytania", false);
    // pierwsze uruchomienie: spis i pliki widoczne, lista dopowiedzeń schowana; potem czytnik pamięta wybór
    for (const [klasa, przycisk, domyslnie] of [["bez-spisu", "btn-spis", false], ["bez-dop", "btn-dop", true], ["bez-drzewa", "btn-drzewo", false], ["bez-ulub", "btn-ulub", false]]) {
      const ukryty = TELEFON.matches ? false : LS.get(klasa, domyslnie);
      document.body.classList.toggle(klasa, ukryty);
      $(przycisk).classList.toggle("wlaczony", !ukryty && !TELEFON.matches);
    }
    podlacz();
    wczytajDrzewo(false);
    wczytajUlubione();
    if (TELEFON.matches) K.lista = K.lista.slice(K.akt, K.akt + 1); // telefon: jeden plik naraz
    rysujKarty();
    const zAdresu = new URLSearchParams(location.hash.slice(1)).get("p");
    if (zAdresu) { if (K.lista.length && !K.lista.includes(zAdresu)) K.nowa = true; otworzZHasha(); }
    else if (K.lista.length) idzDo(K.lista[Math.min(K.akt, K.lista.length - 1)]);
    else if (LS.get("ostatni", null)) idzDo(LS.get("ostatni", null));
    setInterval(sprawdzZmiany, 3000);
    // powrót do okna (np. po wybudzeniu laptopa): sprawdź od razu, zamiast czekać na zegar
    window.addEventListener("focus", sprawdzZmiany);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) sprawdzZmiany(); });
  }

  init();
})();
