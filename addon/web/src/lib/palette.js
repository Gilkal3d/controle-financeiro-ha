// Temas completos (paletas) do site: fundo, superfícies, sidebar e destaque.
//
// O tema é um atributo data-palette no <html> (ver styles/themes.css) e é
// salvo na conta do usuário (PUT /api/auth/theme) — assim vale em todos os
// aparelhos em que a pessoa entrar. O localStorage espelha a escolha para o
// theme-init.js aplicar sem "flash" antes do login.
//
// No tema Padrão o destaque continua vindo da cor do avatar (lib/accent.js);
// nos demais temas é o próprio tema que define o destaque.

import { restoreAccent } from './accent';

const STORAGE_KEY = 'cf.palette';

export const DEFAULT_PALETTE = 'padrao';

export const PALETTES = [
  {
    id: 'padrao',
    name: 'Verde Fluxo',
    hint: 'Padrão do sistema',
    preview: { bg: '#f4f2ec', surface: '#ffffff', sidebar: '#10231b', accent: '#1f9d6b' }
  },
  {
    id: 'oceano',
    name: 'Oceano',
    hint: 'Azul frio e prateado',
    preview: { bg: '#f1f5f9', surface: '#ffffff', sidebar: '#0e2233', accent: '#2563eb' }
  },
  {
    id: 'lavanda',
    name: 'Lavanda',
    hint: 'Roxo suave',
    preview: { bg: '#f4f2fb', surface: '#ffffff', sidebar: '#1c1533', accent: '#7c3aed' }
  },
  {
    id: 'ambar',
    name: 'Âmbar',
    hint: 'Tons quentes de terra',
    preview: { bg: '#f9f4ea', surface: '#fffdfa', sidebar: '#2b1d0b', accent: '#ea580c' }
  },
  {
    id: 'rosa',
    name: 'Rosé',
    hint: 'Vinho e rosa',
    preview: { bg: '#faf2f4', surface: '#fffafb', sidebar: '#331019', accent: '#db2777' }
  },
  {
    id: 'grafite',
    name: 'Grafite',
    hint: 'Cinza monocromático',
    preview: { bg: '#f2f3f4', surface: '#ffffff', sidebar: '#17191c', accent: '#475569' }
  }
];

/** Converte qualquer valor num id válido (o padrão quando não reconhecido). */
export function normalizePalette(id) {
  const value = String(id || '').trim().toLowerCase();
  return PALETTES.some((palette) => palette.id === value) ? value : DEFAULT_PALETTE;
}

/** Tema ativo no momento. */
export function activePalette() {
  return normalizePalette(document.documentElement.dataset.palette);
}

/**
 * Aplica o tema: atualiza data-palette, grava no localStorage e resolve o
 * destaque (no Padrão volta a valer a cor do avatar; nos demais o tema manda).
 * Retorna o id realmente aplicado.
 */
export function applyPalette(id) {
  const palette = normalizePalette(id);
  const root = document.documentElement;
  if (palette === DEFAULT_PALETTE) delete root.dataset.palette;
  else root.dataset.palette = palette;
  try {
    localStorage.setItem(STORAGE_KEY, palette);
  } catch {
    /* sem armazenamento: segue sem persistir */
  }
  if (palette === DEFAULT_PALETTE) {
    // Volta a valer a cor de destaque gravada (cor do avatar).
    restoreAccent();
  } else {
    // O destaque inline (avatar) perde para o tema; remove para não sobrepor.
    root.style.removeProperty('--accent');
  }
  return palette;
}

/** Último tema escolhido neste aparelho (usado antes do login). */
export function getStoredPalette() {
  try {
    return normalizePalette(localStorage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_PALETTE;
  }
}
