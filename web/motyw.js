// Ustawia motyw przed pierwszym rysowaniem strony (bez mignięcia jasnego tła).
// ?motyw=jasny|ciemny w adresie wymusza motyw bez zapisywania (np. do zrzutów ekranu).
try {
  var wymuszony = new URLSearchParams(location.search).get("motyw");
  var m = wymuszony || localStorage.getItem("czytnik.motyw");
  if (m === "jasny" || m === "ciemny") document.documentElement.dataset.motyw = m;
} catch (e) {}
