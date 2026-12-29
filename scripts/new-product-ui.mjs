#!/usr/bin/env node
// Creates a product `_ui` library from templates/product-ui, or, with
// --files-only, (re)writes only the template's shared files in an existing
// one (config, CI, tests/setup.ts) without touching src, README or CLAUDE.md.
//
//   node scripts/new-product-ui.mjs <dir> --product "Mail Box" [--name mail_box_ui] [--owner Sudobility]
//   node scripts/new-product-ui.mjs <dir> --files-only
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const template = resolve(dirname(fileURLToPath(import.meta.url)), '../templates/product-ui');
const args = process.argv.slice(2);
const dir = args[0];
const opt = name => { const i = args.indexOf(`--${name}`); return i > 0 ? args[i + 1] : undefined; };
if (!dir) { console.error('usage: new-product-ui.mjs <dir> --product "Name" [--name pkg_ui] [--owner Org] | --files-only'); process.exit(2); }
const target = resolve(dir);
const dirName = basename(target);
const filesOnly = args.includes('--files-only');
const pkgPath = join(target, 'package.json');
const name = opt('name') ?? (existsSync(pkgPath) ? JSON.parse(readFileSync(pkgPath, 'utf8')).name.replace('@sudobility/', '') : dirName);
const words = name.replace(/_ui$/, '').split(/[_-]/);
const vars = {
  __dir__: dirName,
  __Pascal__: words.map(w => w[0].toUpperCase() + w.slice(1)).join(''),
  __CONST__: words.join('_').toUpperCase(),
  __Product__: opt('product') ?? words.map(w => w[0].toUpperCase() + w.slice(1)).join(' '),
  __owner__: opt('owner') ?? 'Sudobility',
  __description__: `${opt('product') ?? words.join(' ')} UI components for web and React Native, built on @sudobility/ui`,
};
const SHARED = new Set(['eslint.config.js', 'tsconfig.json', 'tsconfig.build.json', 'vitest.config.ts', '.prettierrc', '.prettierignore', '.gitignore', '.gitattributes', '.npmrc', 'scripts/fix-esm-imports.mjs', '.github/workflows/ci-cd.yml', 'tests/setup.ts']);

function walk(d) { return readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; }); }
const fill = text => Object.entries(vars).reduce((t, [k, v]) => t.replaceAll(k, v), text);

for (const file of walk(template)) {
  const rel = relative(template, file);
  if (filesOnly && !SHARED.has(rel)) continue;
  let out = rel === 'package.json' ? null : fill(readFileSync(file, 'utf8'));
  if (rel === 'package.json') {
    const p = JSON.parse(fill(readFileSync(file, 'utf8')));
    p.name = `@sudobility/${name}`;
    out = JSON.stringify(p, null, 2) + '\n';
  }
  const dest = join(target, rel);
  if (!filesOnly && existsSync(dest)) { console.log(`kept existing ${rel}`); continue; }
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, out);
  console.log(`wrote ${rel}`);
}

// Placeholder lengths change line widths: format what was written when the
// library's prettier is installed (otherwise run `bun run format` after `bun install`).
const prettier = join(target, 'node_modules/.bin/prettier');
if (existsSync(prettier)) spawnSync(prettier, ['--write', 'src', 'tests'], { cwd: target, stdio: 'ignore' });
else console.log('run `bun install && bun run format` next');

