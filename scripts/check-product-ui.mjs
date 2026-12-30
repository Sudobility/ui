#!/usr/bin/env node
// Checks that a product `_ui` library follows the shared conventions
// (docs/product-ui-conventions.md) and matches templates/product-ui.
//
//   node scripts/check-product-ui.mjs <lib-dir> [<lib-dir> ...]
//
// Exits non-zero and lists every difference when one does not conform.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join, relative, resolve, dirname, sep } from 'node:path';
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

  // Platform-only components (conventions: "Platform-only components") add a
  // subpath each, and only when their folder exists.
  const ONLY = {
    native: { types: './src/native/index.ts', 'react-native': './src/native/index.ts' },
    web: { types: './dist/web/index.d.ts', import: './dist/web/index.js', default: './dist/web/index.js' },
  };
  const hasOnly = (side) => existsSync(join(dir, 'src', side, 'index.ts'));
  const wantExports = { ...tpkg.exports };
  delete wantExports['./package.json'];
  for (const side of ['native', 'web']) if (hasOnly(side)) wantExports[`./${side}`] = ONLY[side];
  wantExports['./package.json'] = tpkg.exports['./package.json'];
  for (const key of ['type', 'main', 'types', 'exports', 'files', 'scripts', 'license', 'author', 'publishConfig']) {
    const want = key === 'exports' ? wantExports : tpkg[key];
    if (JSON.stringify(pkg[key]) !== JSON.stringify(want)) problems.push(`package.json "${key}" differs from the template${key === 'exports' ? ' (plus ./native and ./web when src/native, src/web exist)' : ''}`);
  }
  for (const side of ['native', 'web']) {
    if (existsSync(join(dir, 'src', side)) && !hasOnly(side)) problems.push(`src/${side}/ needs an index.ts`);
  }
  if (!/^@sudobility\/[a-z0-9_]+_ui$/.test(pkg.name)) problems.push(`package name ${pkg.name} is not @sudobility/<product>_ui`);
  if (!pkg.repository?.url?.endsWith(`/${dirName}.git`)) problems.push(`repository url should end with /${dirName}.git`);
  if (pkg.dependencies && Object.keys(pkg.dependencies).length) problems.push('has runtime "dependencies": use peerDependencies');
  const peers = pkg.peerDependencies ?? {};
  for (const [name, range] of Object.entries(tpkg.peerDependencies)) {
    // A library may need a newer @sudobility/ui than the template's floor.
    const patch = (r) => Number(/^>=0\.0\.(\d+)$/.exec(r ?? '')?.[1] ?? NaN);
    const newer = name === '@sudobility/ui' && patch(peers[name]) >= patch(range);
    if (peers[name] !== range && !newer) problems.push(`peer ${name} should be "${range}" (is ${peers[name] ?? 'missing'})`);
  }
  const hasPlatform = existsSync(join(dir, 'src/platform')) || hasOnly('native') || hasOnly('web');
  for (const name of ['i18next', 'react-i18next', 'react-dom', 'react-native']) {
    const platformPeer = hasPlatform && (name === 'react-dom' || name === 'react-native');
    if (pkg.dependencies?.[name] || (peers[name] && !platformPeer)) problems.push(`must not depend on ${name}`);
    if (peers[name] && platformPeer && !pkg.peerDependenciesMeta?.[name]?.optional) problems.push(`peer ${name} must be optional (platform code)`);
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
      const suffix = /\.(web|native|ios|android|windows|macos)\.tsx?$/.exec(file);
      const area = rel.split(sep)[1];
      const inPlatform = area === 'platform';
      const inOnly = area === 'native' || area === 'web';
      if (suffix && inOnly) problems.push(`${rel}: files in src/${area}/ take no platform suffix`);
      if (!inOnly && /from ['"](\.\.?\/)+(native|web)(\/[^'"]*)?['"]/.test(text)) problems.push(`${rel}: shared code imports a platform-only component (src/native, src/web)`);
      if (area === 'native' && /from ['"](\.\.\/)+web(\/[^'"]*)?['"]/.test(text)) problems.push(`${rel}: src/native imports src/web`);
      if (area === 'web' && /from ['"](\.\.\/)+native(\/[^'"]*)?['"]/.test(text)) problems.push(`${rel}: src/web imports src/native`);
      if (suffix && !inPlatform && !inOnly) problems.push(`${rel}: platform file outside src/platform (branch on UI_PLATFORM, or make a platform pair)`);
      if (suffix && suffix[1] === 'web') problems.push(`${rel}: the web side of a pair is <Name>.tsx, not .web.tsx`);
      if (inPlatform && /\.native\.tsx$/.test(file)) {
        const base = file.replace(/\.native\.tsx$/, '');
        const exported = (path) => [...readFileSync(path, 'utf8').matchAll(/export (?:const|function|class) (\w+)/g)].map((m) => m[1]).sort().join(',');
        if (existsSync(`${base}.tsx`) && existsSync(`${base}.types.ts`)) {
          if (exported(file) !== exported(`${base}.tsx`)) problems.push(`${rel}: exports differ from its web side (${exported(file)} vs ${exported(`${base}.tsx`)})`);
          for (const side of [file, `${base}.tsx`]) if (!/\.types['"]/.test(readFileSync(side, 'utf8'))) problems.push(`${relative(dir, side)}: does not use ${relative(dir, base)}.types`);
        } else if (!existsSync(`${base}.native.ts`) && (existsSync(`${base}.tsx`) || existsSync(`${base}.types.ts`))) {
          problems.push(`${rel}: a pair needs ${relative(dir, base)}.tsx and ${relative(dir, base)}.types.ts`);
        }
      }
      if (!inPlatform && /from ['"][^'"]*\/platform\/[^'"]*\.(native|windows|macos|ios|android)['"]/.test(text)) problems.push(`${rel}: imports a suffixed platform file`);
    }
    const host = existsSync(join(dir, 'src/host.tsx')) ? read('src/host.tsx') : '';
    for (const name of [`${pascal}UiProvider`, `${pascal}UiHost`, 'useTexts', 'useIcon', 'useNavigation', 'useNotify', 'NotifyFn']) {
      if (!new RegExp(`export (function|type|interface|const) ${name}\\b`).test(host)) problems.push(`src/host.tsx does not export ${name}`);
    }
    const index = existsSync(join(dir, 'src/index.ts')) ? read('src/index.ts') : '';
    for (const m of ['./host', './texts', './icons']) if (!index.includes(`'${m}'`)) problems.push(`src/index.ts does not re-export ${m}`);
    if (/from ['"]\.\/(native|web)(\/[^'"]*)?['"]/.test(index)) problems.push('src/index.ts exports a platform-only component (it belongs to the ./native or ./web subpath)');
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
