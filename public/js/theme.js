// Runs before the page paints, so a saved light or dark choice never flashes the other theme.
(function () {
  try {
    var t = localStorage.getItem('tt-theme');
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  } catch (e) {
    /* storage blocked: follow the system setting */
  }
})();
