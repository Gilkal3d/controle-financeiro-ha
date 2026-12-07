// Aplica o tema (claro/escuro) antes do primeiro paint para evitar "flash".
// Arquivo externo (e não inline) para atender à CSP: script-src 'self'.
(function () {
  try {
    var theme = localStorage.getItem('cf.theme');
    if (!theme) theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
  } catch (e) {}

  // Cor de destaque escolhida pelo usuário (cor do avatar) — mesma chave
  // usada por src/lib/accent.js.
  try {
    var accent = localStorage.getItem('cf.accent');
    if (accent && /^#[0-9a-f]{6}$/i.test(accent)) {
      document.documentElement.style.setProperty('--accent', accent);
    }
  } catch (e) {}
})();
