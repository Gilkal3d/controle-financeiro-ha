// Cor de destaque (accent) do site.
// A cor escolhida no perfil (avatar) também vira a cor do site — botões,
// destaques, navegação ativa e gráficos passam a combinar com o avatar.
// O valor é aplicado em --accent (inline, vence os dois temas) e guardado em
// localStorage para o tema inicial (theme-init.js) aplicar sem "flash".

const STORAGE_KEY = 'cf.accent';
const HEX = /^#[0-9a-f]{6}$/i;
// Verde padrão do produto: nesse caso deixamos o tema decidir (o verde do
// modo escuro é mais claro que o do modo claro), então não fixamos nada.
const DEFAULT_ACCENT = '#1f9d6b';

function normalize(color) {
  if (typeof color !== 'string') return '';
  const hex = color.trim();
  return HEX.test(hex) ? hex : '';
}

/** Aplica a cor de destaque. `persist: false` apenas visualiza (prévia). */
export function setAccent(color, { persist = true } = {}) {
  const hex = normalize(color);
  const root = document.documentElement;

  if (!hex || hex.toLowerCase() === DEFAULT_ACCENT) {
    root.style.removeProperty('--accent');
    if (persist) {
      try { localStorage.removeItem(STORAGE_KEY); } catch { /* sem armazenamento */ }
    }
    return;
  }

  if (persist) {
    try { localStorage.setItem(STORAGE_KEY, hex); } catch { /* sem armazenamento */ }
  }
  // Tema completo ativo (lib/palette.js): o destaque é do tema. A cor fica
  // guardada no localStorage e volta a valer quando o tema Padrão estiver ativo.
  const palette = root.dataset.palette;
  if (palette && palette !== 'padrao') return;
  root.style.setProperty('--accent', hex);
}

/** Prévia ao clicar num swatch, sem gravar nada. */
export function previewAccent(color) {
  setAccent(color, { persist: false });
}

/** Reaplica a última cor gravada (usado no carregamento e ao descartar prévia). */
export function restoreAccent() {
  let stored = '';
  try { stored = localStorage.getItem(STORAGE_KEY) || ''; } catch { stored = ''; }
  setAccent(stored, { persist: Boolean(stored) });
}
