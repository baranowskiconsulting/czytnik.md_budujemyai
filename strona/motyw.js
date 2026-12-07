// Motyw strony przed pierwszym rysowaniem: zapisany wybór albo ustawienie systemu.
try {
  var m = localStorage.getItem("czytnikmd.motyw");
  if (m === "light" || m === "dark") document.documentElement.dataset.theme = m;
} catch (e) {}
