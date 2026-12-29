#!/usr/bin/env node
// Audits a web / React Native package pair (plan phase 1a): extracts both
// APIs with scripts/extract-api.mjs, then writes a Markdown report of every
// name the two share and how their props differ, the RN handler names and
// their web equivalents, and the names only one side has.
//
//   node scripts/audit.mjs components > docs/components-audit.md
//   node scripts/audit.mjs building_blocks > docs/building-blocks-audit.md
//
// Needs both repos checked out next to this one, with dependencies installed.

import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const projects = join(here, '..', '..');

const PAIRS = {
  components: {
    web: { repo: 'mail_box_components', pkg: '@sudobility/components' },
    rn: { repo: 'mail_box_components_rn', pkg: '@sudobility/components-rn' },
    entries: { '.': ['src/index.ts', 'src/index.ts'] },
  },
  building_blocks: {
    web: { repo: 'building_blocks', pkg: '@sudobility/building_blocks' },
    rn: { repo: 'building_blocks_rn', pkg: '@sudobility/building_blocks_rn' },
    entries: {
      '.': ['src/index.ts', 'index.ts'],
      './firebase': ['src/firebase.ts', 'firebase.ts'],
    },
  },
};

const pair = PAIRS[process.argv[2]];
if (!pair) {
  process.stderr.write(`usage: audit.mjs ${Object.keys(PAIRS).join('|')}\n`);
  process.exit(2);
}

const extract = (side, index) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [
        join(here, 'extract-api.mjs'),
        join(projects, pair[side].repo),
        ...Object.entries(pair.entries).map(
          ([subpath, files]) => `${subpath}=${files[index]}`
        ),
      ],
      { encoding: 'utf8', maxBuffer: 1 << 28 }
    )
  ).entries;

const web = extract('web', 0);
const rn = extract('rn', 1);

// RN handler names and the web name shared code uses (plan decisions 3, 4,
// 13), with the web event fields the RN component must emulate. `null`: no
// web equivalent, the RN name stays (RN-only, outside the contract).
const HANDLERS = {
  onPress: ['onClick', 'preventDefault, stopPropagation, currentTarget'],
  onChangeText: ['onChange', 'target.value'],
  onValueChange: ['onChange', 'target.value / target.checked'],
  // A submit is web's Enter keydown (web inputs have no submit event).
  onSubmitEditing: ['onKeyDown', "key: 'Enter', target.value"],
  onPressIn: ['onPointerDown', 'clientX, clientY'],
  onPressOut: ['onPointerUp', 'clientX, clientY'],
  // RN fields already have onBlur, which takes the web event.
  onEndEditing: [null, '—'],
  onRequestClose: ['onClose', '—'],
  onDismiss: ['onClose', '—'],
  onSelectionChange: ['onSelect', 'target.selectionStart, selectionEnd'],
  onKeyPress: ['onKeyDown', 'key, preventDefault'],
  onLongPress: [null, '—'],
  onLayout: [null, '—'],
  onRefresh: [null, '—'],
  onEndReached: [null, '—'],
  onMomentumScrollEnd: [null, '—'],
};

// Props compared beyond the components' own: handlers and the ones shared
// code reaches for on every component.
const COMMON = new Set([
  'children',
  'className',
  'disabled',
  'value',
  'checked',
  'placeholder',
  'title',
  'label',
  'variant',
  'size',
  'open',
  'style',
  'href',
]);
const relevant = prop =>
  prop.from === 'own' || /^on[A-Z]/.test(prop.name) || COMMON.has(prop.name);

// Splits a type at its top-level `|`s (not inside (), <>, {}, [] or quotes).
const splitUnion = type => {
  const parts = [];
  let depth = 0;
  let quote = null;
  let start = 0;
  for (let i = 0; i < type.length; i++) {
    const c = type[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if ('(<{['.includes(c)) depth++;
    else if (')>}]'.includes(c) && type[i - 1] !== '=') depth--;
    else if (c === '|' && depth === 0) {
      parts.push(type.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(type.slice(start).trim());
  return parts.filter(Boolean);
};

// Compares types as sets of union members, without `null` / `undefined`
// (optionality is compared on its own), and with react-i18next's augmented
// children read as ReactNode.
const norm = type => {
  const text = type
    .replace(/\s+/g, ' ')
    .replace(
      /ReactI18NextChildren \| Iterable<ReactI18NextChildren>/g,
      'ReactNode'
    );
  const members = splitUnion(text)
    .map(m => m.replace(/^\((.*)\)$/, '$1'))
    .filter(m => m !== 'undefined' && m !== 'null');
  return [...new Set(members)].sort().join(' | ');
};

const lines = [];
const out = line => lines.push(line ?? '');
const code = text =>
  `\`${String(text).replace(/`/g, "'").replace(/\|/g, '\\|')}\``;

let aligned = 0;
const handlerUse = new Map(); // rn handler -> [component]
const details = [];
const summary = [];

for (const subpath of Object.keys(pair.entries)) {
  const w = web[subpath] ?? {};
  const r = rn[subpath] ?? {};
  const shared = Object.keys(w)
    .filter(n => r[n] && w[n].kind === 'component' && r[n].kind === 'component')
    .sort();
  for (const name of shared) {
    const wp = new Map(w[name].props.map(p => [p.name, p]));
    const rp = new Map(r[name].props.map(p => [p.name, p]));
    const names = new Set(
      [...wp.values(), ...rp.values()].filter(relevant).map(p => p.name)
    );
    const rows = [];
    let renames = 0;
    for (const prop of [...names].sort()) {
      const a = wp.get(prop);
      const b = rp.get(prop);
      if (a && b) {
        // Inherited on both sides (DOM vs RN base props): the contract picks
        // the type; not a difference between the two packages.
        if (a.from !== 'own' && b.from !== 'own') continue;
        const typeDiffers = norm(a.type) !== norm(b.type);
        const optDiffers = a.optional !== b.optional;
        // style/className types legitimately differ (CSS vs RN style).
        if ((typeDiffers && prop !== 'style') || optDiffers) {
          rows.push(
            `| ${code(prop)} | ${a.optional ? 'optional' : '**required**'} ${code(norm(a.type))} | ${b.optional ? 'optional' : '**required**'} ${code(norm(b.type))} | ${typeDiffers ? 'type' : ''}${typeDiffers && optDiffers ? ', ' : ''}${optDiffers ? 'optionality' : ''} |`
          );
        }
      } else if (b && !a) {
        let handler = HANDLERS[prop];
        // A rename is proposed only where this web component has the web
        // name; it then takes web's signature (a DOM event, or a plain value
        // where web passes one, e.g. SearchInput's onChange(query)).
        const webTarget = handler?.[0] ? wp.get(handler[0]) : undefined;
        if (handler?.[0] && !webTarget) handler = [null, '—'];
        if (handler) {
          if (!handlerUse.has(prop)) handlerUse.set(prop, []);
          handlerUse
            .get(prop)
            .push(
              webTarget
                ? `${name} (${webTarget.from === 'own' ? norm(webTarget.type) : 'DOM event'})`
                : `${name} (no web counterpart)`
            );
          if (handler[0]) renames++;
        }
        // Inherited RN props without a web counterpart stay RN-only and do
        // not block the contract.
        if (b.from !== 'own' && !handler?.[0]) continue;
        rows.push(
          `| ${code(prop)} | — | ${b.optional ? 'optional' : '**required**'} ${code(norm(b.type))} | RN only${handler?.[0] ? ` → rename to ${code(handler[0])}` : handler ? ' (no web equivalent)' : ''} |`
        );
      } else if (a && !b) {
        if (a.from !== 'own') continue; // HTML attributes RN never has
        rows.push(
          `| ${code(prop)} | ${a.optional ? 'optional' : '**required**'} ${code(norm(a.type))} | — | web only |`
        );
      }
    }
    const label = subpath === '.' ? name : `${subpath.slice(2)}/${name}`;
    if (rows.length === 0) aligned++;
    summary.push(
      `| ${rows.length === 0 ? '✅' : '❌'} | ${code(label)} | ${rows.length} | ${renames || ''} | ${code(w[name].file)} | ${code(r[name].file)} |`
    );
    if (rows.length > 0) {
      details.push(`### ${code(label)}`, '');
      details.push(
        `| Prop | Web | RN | Difference |`,
        `| --- | --- | --- | --- |`
      );
      details.push(...rows, '');
    }
  }
}

const onlyOn = (a, b) =>
  Object.keys(pair.entries).flatMap(subpath =>
    Object.entries(a[subpath] ?? {})
      .filter(
        ([n, e]) =>
          e.kind === 'component' && !(b[subpath]?.[n]?.kind === 'component')
      )
      .map(([n, e]) => ({
        name: subpath === '.' ? n : `${subpath.slice(2)}/${n}`,
        file: e.file,
      }))
  );

const webOnly = onlyOn(web, rn);
const rnOnly = onlyOn(rn, web);

// Phase 1d sorting of the web-only names (plan: icon / mechanical / needs a
// library). Heuristic from the source path and the name; check by hand.
const LIBRARY =
  /chart|graph|audio|video|player|code|syntax|color|picker|map|calendar|editor|markdown|pdf|qr|scanner|camera|drag|sortable|signature|crop/i;
const sortWebOnly = item =>
  /Icon$/.test(item.name) || /\/icons?\//.test(item.file)
    ? 'icon'
    : LIBRARY.test(item.name) || LIBRARY.test(item.file)
      ? 'library'
      : 'mechanical';

out(`# ${pair.web.pkg} ↔ ${pair.rn.pkg} audit`);
out();
out(
  `Generated by \`ui/scripts/audit.mjs ${process.argv[2]}\` from the working trees of \`${pair.web.repo}\` and \`${pair.rn.repo}\` (plan phase 1a). Do not edit: re-run it.`
);
out();
out(
  "Props compared: each component's own props (declared in its repo), every `on*` handler, and the common props shared code uses (`children`, `className`, `disabled`, `value`, …). Inherited HTML attributes and inherited React Native props are left out unless they are handlers. `style` types are not compared (CSS and RN styles differ by design)."
);
out();
out('## Summary');
out();
out(`| | Count |`);
out(`| --- | --- |`);
out(`| Shared components | ${summary.length} |`);
out(`| Already aligned | ${aligned} |`);
out(`| With differences | ${summary.length - aligned} |`);
out(`| Web only | ${webOnly.length} |`);
out(`| RN only | ${rnOnly.length} |`);
out();
out('## Handler renames (decisions 3, 4 and 13)');
out();
out(
  'RN handler props of shared components that the web side does not have. Shared code uses the web name; the RN component accepts it, builds a web-style event with the listed fields, and keeps the RN name as a deprecated alias for one release.'
);
out();
out(
  'Each component is listed with the signature its web counterpart gives the web name: a DOM event is emulated with the listed fields; a plain signature (a value) is matched as it is. "No web counterpart": that web component lacks the web name, so the RN handler stays RN-only there.'
);
out();
out('| RN handler | Web name | Emulated event fields | Components |');
out('| --- | --- | --- | --- |');
for (const [prop, comps] of [...handlerUse.entries()].sort(
  (a, b) => b[1].length - a[1].length
)) {
  const [webName, fields] = HANDLERS[prop];
  out(
    `| ${code(prop)} | ${webName ? code(webName) : 'none (stays RN-only)'} | ${fields} | ${comps.length}: ${comps.map(c => code(c)).join(', ')} |`
  );
}
out();
out('## Shared components');
out();
out('| | Name | Differences | Handler renames | Web source | RN source |');
out('| --- | --- | --- | --- | --- | --- |');
for (const row of summary) out(row);
out();
out('## Differences per component');
out();
for (const line of details) out(line);
out('## Web only (to build on RN, phase 1d)');
out();
for (const group of ['mechanical', 'library', 'icon']) {
  const items = webOnly.filter(i => sortWebOnly(i) === group);
  out(`### ${group} (${items.length})`);
  out();
  out(items.map(i => code(i.name)).join(', ') || '—');
  out();
}
out('## RN only (to build on web, phase 1d)');
out();
out(rnOnly.map(i => `- ${code(i.name)} (${code(i.file)})`).join('\n'));
out();

process.stdout.write(`${lines.join('\n')}\n`);
