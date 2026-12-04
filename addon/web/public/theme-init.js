// Aplica o tema (claro/escuro) antes do primeiro paint para evitar "flash".
// Arquivo externo (e não inline) para atender à CSP: script-src 'self'.
(function () {
  try {
    var theme = localStorage.getItem('cf.theme');
    if (!theme) theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
  } catch (e) {}
})();
