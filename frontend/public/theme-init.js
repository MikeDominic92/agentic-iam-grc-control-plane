/* Applies the saved or requested theme before first paint (external file: CSP forbids inline scripts). */
(function () {
  try {
    var q = new URLSearchParams(window.location.search);
    var t = q.get('theme') || q.get('mode');
    if (t !== 'light' && t !== 'dark') {
      var raw = window.localStorage.getItem('aegisjit:v1:state');
      var saved = raw ? JSON.parse(raw) : null;
      t = saved && saved.v === 1 && (saved.theme === 'dark' || saved.theme === 'light') ? saved.theme : 'light';
    }
    document.documentElement.setAttribute('data-theme', t);
  } catch (e) {
    document.documentElement.setAttribute('data-theme', 'light');
  }
})();
