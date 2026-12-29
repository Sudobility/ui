#!/usr/bin/env node
// Checks that a product `_ui` library follows the shared conventions
// (docs/product-ui-conventions.md) and matches templates/product-ui.
//
//   node scripts/check-product-ui.mjs <lib-dir> [<lib-dir> ...]
//
// Exits non-zero and lists every difference when one does not conform.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join, relative, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const template = resolve(dirname(fileURLToPath(import.meta.url)), '../templates/product-ui');
const SAME_FILES = [
  'eslint.config.js', 'tsconfig.json', 'tsconfig.build.json', 'vitest.config.ts',
  '.prettierrc', '.prettierignore', '.gitignore', '.gitattributes', '.npmrc',
  'scripts/fix-esm-imports.mjs', '.github/workflows/ci-cd.yml', 'tests/setup.ts',
];
const REQUIRED = ['src/index.ts', 'src/host.tsx', 'src/texts.ts', 'src/icons.tsx', 'tests/render.tsx', 'CLAUDE.md', 'README.md'];

export function names(pkgName) {
  const base = pkgName.replace(/^@sudobility\//, '').replace(/_ui$/, '');
  const words = base.split(/[_-]/);
  return {
    pascal: words.map(w => w[0].toUpperCase() + w.slice(1)).join(''),
    constant: words.join('_').toUpperCase(),
  };
}

function walk(dir) {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

function check(dir) {
  const problems = [];
  const read = f => readFileSync(join(dir, f), 'utf8');
  const tmpl = f => readFileSync(join(template, f), 'utf8');
  const pkg = JSON.parse(read('package.json'));
  const tpkg = JSON.parse(tmpl('package.json'));
  const dirName = basename(resolve(dir));
  const { pascal } = names(pkg.name);

  for (const f of SAME_FILES) {
    if (!existsSync(join(dir, f))) { problems.push(`missing ${f}`); continue; }
    if (read(f) !== tmpl(f).replaceAll('__dir__', dirName)) problems.push(`${f} differs from the template`);
  }
  for (const f of REQUIRED) if (!existsSync(join(dir, f))) problems.push(`missing ${f}`);
  if (existsSync(join(dir, 'scripts'))) {
    const extra = readdirSync(join(dir, 'scripts')).filter(f => f !== 'fix-esm-imports.mjs');
    if (extra.length) problems.push(`scripts/ has extra files: ${extra.join(', ')} (use ~/projects/ui/scripts/dev-sync.sh)`);
  }

  for (const key of ['type', 'main', 'types', 'exports', 'files', 'scripts', 'license', 'author', 'publishConfig']) {
    if (JSON.stringify(pkg[key]) !== JSON.stringify(tpkg[key])) problems.push(`package.json "${key}" differs from the template`);
  }
  if (!/^@sudobility\/[a-z0-9_]+_ui$/.test(pkg.name)) problems.push(`package name ${pkg.name} is not @sudobility/<product>_ui`);
  if (!pkg.repository?.url?.endsWith(`/${dirName}.git`)) problems.push(`repository url should end with /${dirName}.git`);
  if (pkg.dependencies && Object.keys(pkg.dependencies).length) problems.push('has runtime "dependencies": use peerDependencies');
  const peers = pkg.peerDependencies ?? {};
  for (const [name, range] of Object.entries(tpkg.peerDependencies)) {
    if (peers[name] !== range) problems.push(`peer ${name} should be "${range}" (is ${peers[name] ?? 'missing'})`);
  }
  for (const name of ['i18next', 'react-i18next', 'react-dom', 'react-native']) {
    if (peers[name] || pkg.dependencies?.[name]) problems.push(`must not depend on ${name}`);
  }
  for (const [name, range] of Object.entries(peers)) {
    if (!name.startsWith('@sudobility/') || name in tpkg.peerDependencies) continue;
    const m = /^(\^|>=)?(\d+)\.(\d+)\.\d+/.exec(range);
    if (!m) { problems.push(`peer ${name}: unexpected range ${range}`); continue; }
    const want = m[2] === '0' && m[3] === '0' ? '>=' : '^';
    if (m[1] !== want) problems.push(`peer ${name}: use "${want}" for ${m[2]}.${m[3]}.x (is ${range})`);
    if (!(pkg.devDependencies ?? {})[name]) problems.push(`peer ${name} is missing from devDependencies`);
  }

  if (existsSync(join(dir, 'src'))) {
    for (const file of walk(join(dir, 'src'))) {
      const text = readFileSync(file, 'utf8');
      const rel = relative(dir, file);
      if (/\buseTranslation\b|from ['"](react-)?i18next['"]/.test(text)) problems.push(`${rel}: uses i18n directly (texts come through the provider)`);
      if (/\.(web|native|ios|android)\.tsx?$/.test(file)) problems.push(`${rel}: platform file (branch on UI_PLATFORM instead)`);
    }
    const host = existsSync(join(dir, 'src/host.tsx')) ? read('src/host.tsx') : '';
    for (const name of [`${pascal}UiProvider`, `${pascal}UiHost`, 'useTexts', 'useIcon', 'useNavigation', 'useNotify', 'NotifyFn']) {
      if (!new RegExp(`export (function|type|interface|const) ${name}\\b`).test(host)) problems.push(`src/host.tsx does not export ${name}`);
    }
    const index = existsSync(join(dir, 'src/index.ts')) ? read('src/index.ts') : '';
    for (const m of ['./host', './texts', './icons']) if (!index.includes(`'${m}'`)) problems.push(`src/index.ts does not re-export ${m}`);
  }
  const claude = existsSync(join(dir, 'CLAUDE.md')) ? read('CLAUDE.md') : '';
  if (!claude.includes('Git policy')) problems.push('CLAUDE.md lacks the git policy block');
  if (!claude.includes('product-ui-conventions.md')) problems.push('CLAUDE.md does not point at the conventions');
  return problems;
}

const dirs = process.argv.slice(2);
if (!dirs.length) { console.error('usage: check-product-ui.mjs <lib-dir> [...]'); process.exit(2); }
let failed = 0;
for (const dir of dirs) {
  const problems = check(dir);
  if (problems.length) { failed++; console.log(`✗ ${dir}`); for (const p of problems) console.log(`    ${p}`); }
  else console.log(`✓ ${dir}`);
}
process.exit(failed ? 1 : 0);
