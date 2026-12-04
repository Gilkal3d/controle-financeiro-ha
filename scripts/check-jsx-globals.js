'use strict';
// Varre JSX procurando componentes/ícones usados mas nunca importados/declarados.
// (Erros como "Sparkles is not defined" só aparecem em runtime.)
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', 'addon', 'web', 'src');
const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(jsx?|tsx?)$/.test(entry.name)) files.push(full);
  }
})(root);

const problems = [];
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  const declared = new Set();

  // imports: { a, b as c } / default / namespace
  for (const m of src.matchAll(/import\s+([\s\S]*?)\s+from\s+['"][^'"]+['"]/g)) {
    const clause = m[1];
    const brace = clause.match(/\{([^}]*)\}/);
    if (brace) {
      for (const part of brace[1].split(',')) {
        const name = part.trim().split(/\s+as\s+/).pop().trim();
        if (name) declared.add(name);
      }
    }
    const before = clause.replace(/\{[^}]*\}/, '').split(',')[0].trim();
    if (before && /^[A-Za-z_$]/.test(before)) declared.add(before);
  }
  // declarações locais e destructuring
  for (const m of src.matchAll(/(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g)) declared.add(m[1]);
  for (const m of src.matchAll(/const\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) {
      const name = part.trim().split(':').pop().trim();
      if (name) declared.add(name);
    }
  }
  // props do componente: function X({ a, b })
  for (const m of src.matchAll(/function\s+[A-Za-z_$][\w$]*\s*\(\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) {
      const name = part.trim().split(':').pop().trim();
      if (name) declared.add(name);
    }
  }

  const used = new Set();
  for (const m of src.matchAll(/<([A-Z][A-Za-z0-9.]*)/g)) used.add(m[1].split('.')[0]);
  for (const m of src.matchAll(/icon=\{([A-Z][A-Za-z0-9.]*)\}/g)) used.add(m[1].split('.')[0]);
  for (const m of src.matchAll(/\b(?:icon|iconName):\s*([A-Z][A-Za-z0-9.]*)/g)) used.add(m[1].split('.')[0]);

  const globals = new Set(['React', 'Fragment', 'StrictMode', 'Suspense', 'Math', 'JSON', 'Date', 'Number', 'String', 'Boolean', 'Array', 'Object', 'Map', 'Set', 'Intl', 'URL', 'localStorage', 'navigator', 'document', 'window', 'fetch', 'console', 'Recharts']);
  for (const name of used) {
    if (declared.has(name) || globals.has(name)) continue;
    problems.push(`${path.relative(root, file)}: ${name}`);
  }
}

if (problems.length) {
  console.log('Possíveis identificadores não definidos:');
  for (const p of problems) console.log('  ' + p);
} else {
  console.log('Nenhum identificador não definido encontrado.');
}
