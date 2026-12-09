/* Czytnik MD — strona: przełącznik motywu i okno pobierania (dwie zgody → pobranie na komputer
   albo instalacja na Androidzie). Zaznaczenie zgód nie jest nigdzie zapisywane ani wysyłane. */
"use strict";
(() => {
  const $ = (s) => document.querySelector(s);

  // ---------------------------------------------------------------- motyw
  const przycisk = $("#btn-motyw");
  if (przycisk) {
    przycisk.addEventListener("click", () => {
      const ciemny = document.documentElement.dataset.theme
        ? document.documentElement.dataset.theme === "dark"
        : matchMedia("(prefers-color-scheme: dark)").matches;
      const nowy = ciemny ? "light" : "dark";
      document.documentElement.dataset.theme = nowy;
      try { localStorage.setItem("czytnikmd.motyw", nowy); } catch (e) { /* tryb prywatny */ }
    });
  }

  // ---------------------------------------------------------------- pobieranie
  const okno = $("#okno-pobierz");
  if (!okno) return;
  const zgodaRegulamin = $("#zgoda-regulamin");
  const zgodaPolityka = $("#zgoda-polityka");
  const pobierz = $("#btn-pobierz-plik");
  const zainstaluj = $("#btn-zainstaluj-telefon");
  const naKomputer = $("#na-komputer");
  const naAndroida = $("#na-androida");
  const naTelefon = $("#na-telefon");
  const android = /Android/i.test(navigator.userAgent);
  const telefon = android || /iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));

  // Android: na pierwszym miejscu instalacja na telefonie, pobieranie na komputer jako drugi przycisk
  if (android) {
    for (const t of document.querySelectorAll("[data-telefon]")) {
      const p = t.parentElement.querySelector("[data-pobierz]");
      if (!p || p.parentElement !== t.parentElement) continue;
      t.classList.replace("btn-drugi", "btn-glowny");
      p.classList.replace("btn-glowny", "btn-drugi");
      t.parentElement.insertBefore(t, p);
    }
  }

  function odblokuj(el, ok) {
    el.setAttribute("aria-disabled", ok ? "false" : "true");
    el.tabIndex = ok ? 0 : -1;
  }

  function odswiez() {
    const ok = zgodaRegulamin.checked && zgodaPolityka.checked;
    odblokuj(pobierz, ok);
    odblokuj(zainstaluj, ok);
    naKomputer.hidden = telefon;
    naAndroida.hidden = !android;
    naTelefon.hidden = !(telefon && !android && ok);
    $("#telefon-z-komputera").hidden = telefon;
    $("#plik-info").hidden = telefon;
    $("#podpowiedz-zgody").hidden = ok;
    $("#podpowiedz-android").hidden = !(android && ok);
  }

  function otworz() {
    zgodaRegulamin.checked = false;
    zgodaPolityka.checked = false;
    odswiez();
    if (typeof okno.showModal === "function") okno.showModal(); else okno.setAttribute("open", "");
  }

  for (const b of document.querySelectorAll("[data-pobierz], [data-telefon]")) b.addEventListener("click", otworz);
  zgodaRegulamin.addEventListener("change", odswiez);
  zgodaPolityka.addEventListener("change", odswiez);
  $("#btn-zamknij").addEventListener("click", () => okno.close());
  okno.addEventListener("click", (e) => { if (e.target === okno) okno.close(); });

  pobierz.addEventListener("click", (e) => {
    if (pobierz.getAttribute("aria-disabled") === "true") { e.preventDefault(); return; }
    setTimeout(() => okno.close(), 400);
  });
  zainstaluj.addEventListener("click", (e) => {
    if (zainstaluj.getAttribute("aria-disabled") === "true") e.preventDefault();
  });

  $("#btn-link-telefon").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(location.origin + "/");
      $("#btn-link-telefon").textContent = "Skopiowano link";
    } catch (e) { $("#btn-link-telefon").textContent = location.host; }
  });

  $("#btn-wyslij-link").addEventListener("click", async () => {
    const dane = { title: "Czytnik MD", text: "Czytnik MD — pobierz na komputer z Windows:", url: location.origin + "/" };
    try {
      if (navigator.share) { await navigator.share(dane); return; }
      await navigator.clipboard.writeText(dane.url);
      $("#btn-wyslij-link").textContent = "Skopiowano link";
    } catch (e) { /* anulowane udostępnianie */ }
  });

  // nazwa, rozmiar i suma kontrolna paczki (plik tworzy narzedzia/paczka.py)
  fetch("pobierz/info.json", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((info) => {
      if (!info) return;
      pobierz.href = "pobierz/" + info.plik;
      pobierz.setAttribute("download", info.plik);
      $("#info-plik").textContent = info.plik + " · " + (info.rozmiar / 1024).toFixed(0) + " KB · wersja " + info.wersja;
      $("#info-sha").textContent = info.sha256;
      for (const el of document.querySelectorAll("[data-wersja]")) el.textContent = info.wersja;
    })
    .catch(() => {});
})();
