// Ustawia motyw przed pierwszym rysowaniem strony (bez mignięcia jasnego tła).
try {
  var m = localStorage.getItem("czytnik.motyw");
  if (m === "jasny" || m === "ciemny") document.documentElement.dataset.motyw = m;
} catch (e) {}
