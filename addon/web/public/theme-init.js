// Aplica tema (claro/escuro), paleta completa e cor de destaque antes do
// primeiro paint para evitar "flash".
// Arquivo externo (e não inline) para atender à CSP: script-src 'self'.
(function () {
  // Lista espelhada de src/lib/palette.js (theme-init não pode importar módulos).
  var PALETTES = ['padrao', 'oceano', 'lavanda', 'ambar', 'rosa', 'grafite'];

  try {
    var theme = localStorage.getItem('cf.theme');
    if (!theme) theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
  } catch (e) {}

  // Tema completo escolhido na conta (espelhado no localStorage no login).
  try {
    var palette = localStorage.getItem('cf.palette');
    if (palette && PALETTES.indexOf(palette) !== -1 && palette !== 'padrao') {
      document.documentElement.dataset.palette = palette;
    }
  } catch (e) {}

  // Cor de destaque escolhida pelo usuário (cor do avatar) — mesma chave
  // usada por src/lib/accent.js. Em tema completo o destaque é do tema.
  try {
    var accent = localStorage.getItem('cf.accent');
    var themed = document.documentElement.dataset.palette;
    if (accent && !themed && /^#[0-9a-f]{6}$/i.test(accent)) {
      document.documentElement.style.setProperty('--accent', accent);
    }
  } catch (e) {}
})();
