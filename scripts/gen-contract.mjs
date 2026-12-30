#!/usr/bin/env node
// Writes each subpath's contract and its two entries from the APIs of the web
// and React Native packages it re-exports (plan phases 1b and 2):
//
//   node scripts/gen-contract.mjs [target ...] [--published]
//
// Targets: `components` (@sudobility/components / -rn), `building_blocks`
// and `building_blocks/firebase` (@sudobility/building_blocks / _rn). No
// target: all of them.
//
// For every component both packages export, the contract's props are those
// both accept with the same type:
//   - a prop of the same type on both sides (after normalising unions and
//     react-i18next's children) is picked from the web props, required if
//     either side requires it;
//   - a web DOM handler (`onClick`, `onChange`, …) that the RN component also
//     takes under the web name, with components-rn's emulated event, is typed
//     with the matching `Ui*` event of ../src/events.ts (components only);
//   - everything else (one side only, or typed differently) is left out and
//     listed by `bun run audit`, the work list for aligning it.
// `style` never enters (CSS and RN styles differ). A component whose props
// would be empty except for children/className still enters: it renders.
//
// Values (hooks, functions, constants, contexts) and types: `components`
// takes a fixed list of platform services; the building_blocks targets take
// every name both packages export, a value when the RN value fits the web
// declaration, a type when the two are assignable both ways.
//
// Everything is verified with tsc; what fails is listed, with tsc's reason,
// in the target's pending doc. Re-run after either package changes; the
// parity checks in tests/parity then confirm both packages satisfy what was
// written.

import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const projects = join(root, '..');

const TARGETS = {
  components: {
    web: ['mail_box_components', 'src/index.ts'],
    rn: ['mail_box_components_rn', 'src/index.ts'],
    webPkg: '@sudobility/components',
    rnPkg: '@sudobility/components-rn',
    dir: 'src/components',
    files: ['contract.ts', 'index.web.ts', 'index.native.ts'],
    pendingDoc: 'docs/components-pending.md',
    events: true,
    // Functions both packages export with one signature (plan ui.md:
    // platform services, so shared code needs no platform file).
    values: [
      'cn',
      'openUrl',
      'copyText',
      'canCopyText',
      'shareContent',
      'canShare',
      'useKeyboardShortcut',
      'matchesShortcut',
      'useOutsidePress',
      'saveFile',
      'canSaveFile',
      'pickFile',
      'canPickFile',
      'setFileServices',
      'bytesToUri',
      'useWindowSize',
      'getPixelRatio',
      'cropImageTiles',
      'canCropImage',
      'setImageServices',
      'parseMarkdown',
      'parseMarkdownInline',
      'markdownText',
      'safeMarkdownUrl',
      'decodeMarkdownEntities',
      'setMenuPresenter',
    ],
    types: [
      'OpenUrlOptions',
      'ShareContent',
      'KeyboardShortcutEvent',
      'KeyboardShortcutOptions',
      'KeyEventLike',
      'MatchShortcutOptions',
      'PickedFile',
      'FileServices',
      'SaveFileOptions',
      'PickFileOptions',
      'OutsidePressRef',
      'OutsidePressOptions',
      'DataAttributes',
      'DynamicStyle',
      'ElementSize',
      'ElementKeyEvent',
      'DragPoint',
      'ActionMenuItem',
      'RadioOption',
      'LazyListContentStyle',
      'ElementHandle',
      'InputHandle',
      'PressPoint',
      'WindowPoint',
      'ReorderSide',
      'ReorderDrop',
      'CropImageTilesOptions',
      'ImageServices',
      'MarkdownBlock',
      'MarkdownInline',
      'MarkdownListItem',
      'MarkdownAlign',
      'GraphNode',
      'GraphEdge',
      'GraphEdgeRouting',
      'GraphDirection',
      'ScrollAreaHandle',
      'ScrollOffset',
      'NativeSelectOption',
      'NativeSelectGroup',
      'MenuPresenter',
      'MenuPresenterItem',
      'ElementBox',
      'PressModifiers',
      'ActionMenuCloseReason',
      'GraphView',
      'GraphSurfaceHandle',
    ],
    platformSpecific: {
      FileInput:
        "web's `onChange` hands over DOM `File`s and React Native has no equivalent; each platform keeps its own API (decision 2026-12-28).",
    },
  },
  building_blocks: {
    web: ['building_blocks', 'src/index.ts'],
    rn: ['building_blocks_rn', 'index.ts'],
    webPkg: '@sudobility/building_blocks',
    rnPkg: '@sudobility/building_blocks_rn',
    dir: 'src/building_blocks',
    files: ['contract.ts', 'index.web.ts', 'index.native.ts'],
    pendingDoc: 'docs/building-blocks-pending.md',
    events: false,
    values: 'auto',
    types: 'auto',
    // Props a block inherits from these packages (a components-rn layout's)
    // are its own for comparison, not HTML/RN base attributes.
    ownScopes: ['@sudobility/'],
    platformSpecific: {},
  },
  'building_blocks/firebase': {
    web: ['building_blocks', 'src/firebase.ts'],
    rn: ['building_blocks_rn', 'firebase.ts'],
    webPkg: '@sudobility/building_blocks/firebase',
    rnPkg: '@sudobility/building_blocks_rn/firebase',
    dir: 'src/building_blocks',
    files: ['firebase.contract.ts', 'firebase.web.ts', 'firebase.native.ts'],
    pendingDoc: 'docs/building-blocks-firebase-pending.md',
    events: false,
    values: 'auto',
    types: 'auto',
    ownScopes: ['@sudobility/'],
    platformSpecific: {},
  },
};

// The components' domain bundles the page packages use
// (`@sudobility/components/<domain>` and `@sudobility/components-rn/<domain>`).
for (const domain of ['subscription', 'entity', 'ratelimit', 'web3']) {
  TARGETS[`components/${domain}`] = {
    web: ['mail_box_components', `src/${domain}/index.ts`],
    rn: ['mail_box_components_rn', `src/${domain}/index.ts`],
    webPkg: `@sudobility/components/${domain}`,
    rnPkg: `@sudobility/components-rn/${domain}`,
    dir: `src/components/${domain}`,
    files: ['contract.ts', 'index.web.ts', 'index.native.ts'],
    pendingDoc: `docs/components-${domain}-pending.md`,
    events: true,
    values: 'auto',
    types: 'auto',
    // Props a domain component inherits from the root components are its own.
    ownScopes: ['@sudobility/'],
    platformSpecific: {},
  };
}

const args = process.argv.slice(2);
const project = args.includes('--published')
  ? 'tsconfig.json'
  : 'tsconfig.local.json';
const chosen = args.filter(a => !a.startsWith('--'));
for (const name of chosen) {
  if (!TARGETS[name]) throw new Error(`unknown target ${name}`);
}

const extract = (repo, file) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [join(here, 'extract-api.mjs'), join(projects, repo), `.=${file}`],
      { encoding: 'utf8', maxBuffer: 1 << 28 }
    )
  ).entries['.'];

// Web DOM handlers and the contract event each maps to, with the
// components-rn type that emulates it (the RN prop must be this, or the RN
// component does not emulate the event and the handler stays out).
const DOM_HANDLERS = {
  onClick: ['UiPointerEvent', /WebPointerEvent/],
  onPointerDown: ['UiPointerEvent', /WebPointerEvent/],
  onPointerUp: ['UiPointerEvent', /WebPointerEvent/],
  onChange: ['UiChangeEvent', /WebChangeEvent/],
  onKeyDown: ['UiKeyboardEvent', /WebKeyboardEvent/],
  onFocus: ['UiFieldEvent', /WebTextEvent/],
  onBlur: ['UiFieldEvent', /WebTextEvent/],
  onSelect: ['UiFieldEvent', /WebTextEvent/],
};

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
const norm = type =>
  [
    ...new Set(
      splitUnion(
        type
          .replace(/\s+/g, ' ')
          .replace(
            /ReactI18NextChildren \| Iterable<ReactI18NextChildren>/g,
            'ReactNode'
          )
          // React's alias for ARIA booleans, written out as RN types it.
          .replace(/\bBooleanish\b/g, 'boolean | "true" | "false"')
      )
        .map(m => m.replace(/^\((.*)\)$/, '$1'))
        .filter(m => m !== 'undefined' && m !== 'null')
    ),
  ]
    .sort()
    .join(' | ');

// Types that name something only one package has cannot be compared by text:
// a prop typed with a package-local name enters only when it is a primitive
// or literal union, which reads the same on both sides.
const PORTABLE =
  /^(string|number|boolean|ReactNode|"[^"]*"|-?\d+(\.\d+)?|true|false)$/;
const portable = type => splitUnion(norm(type)).every(m => PORTABLE.test(m));

/** Both packages' types for a prop admit `null` (norm drops it, so raw). */
const hasNull = type =>
  splitUnion(type.replace(/\s+/g, ' ')).some(
    m => m.replace(/^\((.*)\)$/, '$1') === 'null'
  );
const bothNullable = (a, b) => hasNull(a.type) && hasNull(b.type);

// Simple value callbacks web passes plainly (SearchInput's onChange(query)):
// portable when every parameter is.
/**
 * A function type (optionally with undefined), whatever its arguments: an
 * arrow type, or a named handler type (`WebEventHandler<WebPointerEvent>`).
 */
const isCallback = type =>
  splitUnion(norm(type))
    .filter(m => m !== 'undefined')
    .every(m => /^\(.*\) => .+$/.test(m) || /^\w*Handler<.+>$/.test(m));

const portableCallback = type => {
  const m = /^\(([^()]*)\) => (void|unknown)$/.exec(norm(type));
  if (!m) return false;
  if (m[1].trim() === '') return true;
  return m[1]
    .split(',')
    .map(p => p.split(':').slice(1).join(':').trim())
    .every(t => splitUnion(t).every(x => PORTABLE.test(x)));
};

// Props compared even when both sides inherit them (HTML attributes on web,
// RN base props on RN): the ones shared code reaches for.
const COMMON = new Set([
  'children',
  'className',
  'disabled',
  'id',
  'name',
  'value',
  'defaultValue',
  'checked',
  'placeholder',
  'title',
  'label',
  'maxLength',
  'autoFocus',
  'testID',
  // ARIA props React Native also takes (0.71+), with the same types.
  'aria-label',
  'aria-live',
  'aria-hidden',
  'aria-busy',
]);

// A React context is callable under React 19's types, but shared code needs
// it whole (`useContext`, `.Provider`): a value, not a component.
const isContext = n => /Context$/.test(n);

function componentsOf(web, rn, events, ownScopes = []) {
  const own = p =>
    p.from === 'own' || ownScopes.some(scope => p.from.startsWith(scope));
  const shared = Object.keys(web)
    .filter(
      n =>
        web[n].kind === 'component' &&
        rn[n]?.kind === 'component' &&
        !isContext(n)
    )
    .sort();
  const components = [];
  for (const name of shared) {
    const wp = new Map(
      web[name].props.map(p => [
        p.name,
        { ...p, from: own(p) ? 'own' : p.from },
      ])
    );
    const rp = new Map(
      rn[name].props.map(p => [p.name, { ...p, from: own(p) ? 'own' : p.from }])
    );
    // An RN component that takes any props (a stand-in that renders
    // nothing) accepts each of the web component's own props as web types it.
    if (rn[name].open) {
      for (const [prop, a] of wp) {
        if (!rp.has(prop) && a.from === 'own') rp.set(prop, a);
      }
    }
    const picked = [];
    const required = [];
    const handlers = [];
    const literal = [];
    const nullable = [];
    for (const [prop, a] of wp) {
      const b = rp.get(prop);
      if (!b || prop === 'style' || prop === 'ref' || prop === 'key') continue;
      const dom = events ? DOM_HANDLERS[prop] : undefined;
      // A DOM handler: inherited from the HTML attributes, or declared by the
      // web component itself with a React DOM event type.
      const domTyped =
        /(Mouse|Pointer|Change|Keyboard|Focus|Form|UI|Synthetic)Event(Handler)?<|EventHandler<HTML/.test(
          a.type
        );
      if (dom && (a.from !== 'own' || domTyped)) {
        if (dom[1].test(b.type)) {
          handlers.push(
            `${key(prop)}${a.optional && b.optional ? '?' : ''}: UiHandler<${dom[0]}>`
          );
        }
        continue;
      }
      if (/^on[A-Z]/.test(prop)) {
        // Own callbacks: same plain signature on both sides.
        // A callback a component declares: tsc then drops an optional one
        // whose arguments RN cannot take (the w_/n_ checks below), so a named
        // argument type (an Error, an entity, tracking data) can enter.
        // Inherited on both sides (HTML vs RN base props: different event
        // types), only a plain-argument callback with the same signature.
        const inheritedBoth = a.from !== 'own' && b.from !== 'own';
        if (
          (inheritedBoth
            ? norm(a.type) === norm(b.type) && portableCallback(a.type)
            : isCallback(a.type) && isCallback(b.type)) ||
          !a.optional ||
          !b.optional
        ) {
          picked.push(prop);
          if (!a.optional || !b.optional) required.push(prop);
          if (bothNullable(a, b)) nullable.push(prop);
        }
        continue;
      }
      // Inherited on both sides (HTML vs RN attributes) only for the common
      // props; the contract is about what the components define.
      if (a.from !== 'own' && b.from !== 'own' && !COMMON.has(prop)) {
        continue;
      }
      // Portable on both sides but not the same union (web `value` is
      // string | number | readonly string[], RN's is string): the contract
      // takes what both accept, written out.
      if (norm(a.type) !== norm(b.type)) {
        const bm = new Set(splitUnion(norm(b.type)));
        const both = splitUnion(norm(a.type)).filter(
          m => bm.has(m) && PORTABLE.test(m)
        );
        // No portable member in common: the usual rule below (picked from web
        // if required, then checked by tsc), never silently dropped.
        if (both.length) {
          const req = !a.optional || !b.optional;
          literal.push(`${key(prop)}${req ? '' : '?'}: ${both.join(' | ')}`);
          continue;
        }
      }
      // Same type text, or required by either side (shared code cannot use
      // the component without it): picked from web, then checked by tsc.
      const sameText = norm(a.type) === norm(b.type);
      if (
        (sameText && (portable(a.type) || a.from === 'own')) ||
        !a.optional ||
        !b.optional
      ) {
        picked.push(prop);
        if (!a.optional || !b.optional) required.push(prop);
        if (bothNullable(a, b)) nullable.push(prop);
      }
    }
    // Required RN props web lacks: the component cannot be shared yet.
    const rnOnlyRequired = [...rp.values()]
      .filter(p => !p.optional && !wp.has(p.name) && p.name !== 'children')
      .map(p => p.name);
    components.push({
      name,
      typeParams: web[name].typeParams,
      picked,
      required,
      nullable,
      handlers: [...handlers, ...literal],
      rnOnlyRequired,
    });
  }
  return components;
}

const q = s => `'${s}'`;
// A prop's web type without `undefined` (optionality is the `?`), and
// without `null` unless both packages accept it (`Nullable`: an
// `error?: string | null` on each side; web's cva variants allow null where
// RN's do not). `children` keeps its declared type whole: a ReactNode
// includes both.
const sharedHelpers = `type Props<C extends JSXElementConstructor<any>> = ComponentProps<C>;
type Prop<
  C extends JSXElementConstructor<any>,
  K extends keyof Props<C>,
  Nullable,
> = K extends 'children'
  ? Props<C>[K]
  : K extends Nullable
    ? Exclude<Props<C>[K], undefined>
    : NonNullable<Props<C>[K]>;
// The same over a props type, for generic components: unconstrained keys, as
// the props of \`typeof Web.Table<T>\` are only known once T is.
type SharedOf<P, Optional, Required, Nullable = never> = {
  [K in Optional & keyof P]?: K extends 'children'
    ? P[K]
    : K extends Nullable
      ? Exclude<P[K], undefined>
      : NonNullable<P[K]>;
} & {
  [K in Required & keyof P]-?: K extends 'children'
    ? P[K]
    : K extends Nullable
      ? Exclude<P[K], undefined>
      : NonNullable<P[K]>;
};
type Shared<
  C extends JSXElementConstructor<any>,
  Optional extends keyof Props<C>,
  Required extends keyof Props<C>,
  Nullable extends keyof Props<C> = never,
> = { [K in Optional]?: Prop<C, K, Nullable> } & {
  [K in Required]-?: Prop<C, K, Nullable>;
};
`;

/** A prop name as an object-type key: quoted unless an identifier (aria-*). */
const key = name => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : `'${name}'`);

/** The contract's import path to src/events. */
const eventsPath = t => {
  const rel = relative(join(root, t.dir), join(root, 'src/events'));
  return rel.startsWith('.') ? rel : `./${rel}`;
};

function preamble(name, t) {
  if (name === 'components') {
    return {
      header: `// GENERATED by scripts/gen-contract.mjs from @sudobility/components and
// @sudobility/components-rn. Do not edit: align the packages, then re-run it.
// docs/components-audit.md lists what each component's contract leaves out.
`,
      body: `/**
 * \`@sudobility/ui/components\`: the components both \`@sudobility/components\`
 * (web) and \`@sudobility/components-rn\` (React Native) export, with the props
 * both accept the same way. Shared code is type-checked against this file
 * only. The props are those of the web components (picked by name), so the
 * contract needs \`@sudobility/components\` installed for its types.
 */
import type {
  ComponentProps,
  ComponentType,
  JSXElementConstructor,
} from 'react';
import type * as Web from '@sudobility/components';

import type {
  UiChangeEvent,
  UiFieldEvent,
  UiHandler,
  UiKeyboardEvent,
  UiPointerEvent,
} from '../events';

export type * from '../events';

${sharedHelpers}
// Keeps the event types imported when no component uses one of them.
export type ContractEvents =
  | UiChangeEvent
  | UiFieldEvent
  | UiKeyboardEvent
  | UiPointerEvent;
`,
      valuesDoc:
        '/** Platform services and helpers: the same function on every platform. */',
    };
  }
  return {
    header: `// GENERATED by scripts/gen-contract.mjs from ${t.webPkg} and
// ${t.rnPkg}. Do not edit: align the packages, then re-run it.
// \`bun run audit\` lists what each component's contract leaves out;
// ${t.pendingDoc} what cannot enter yet.
`,
    body: (hasComponents, usesWeb) => `/**
 * \`@sudobility/ui/${name}\`: what both \`${t.webPkg}\` (web) and
 * \`${t.rnPkg}\` (React Native) export under the web names (plan decision
 * 1): the components with the props both accept the same way, and the
 * hooks, functions, values and types both provide. Shared code is
 * type-checked against this file only; its types are the web package's.
 */
${
  hasComponents
    ? `import type {
  ComponentProps,
  ComponentType,
  JSXElementConstructor,
} from 'react';
`
    : ''
}${usesWeb ? `import type * as Web from '${t.webPkg}';\n` : ''}${
      t.events && hasComponents
        ? `
import type {
  UiChangeEvent,
  UiFieldEvent,
  UiHandler,
  UiKeyboardEvent,
  UiPointerEvent,
} from '${eventsPath(t)}';
`
        : ''
    }
${hasComponents ? sharedHelpers : ''}${
      t.events && hasComponents
        ? `
// Keeps the event types imported when no component uses one of them.
export type ContractEvents =
  | UiChangeEvent
  | UiFieldEvent
  | UiKeyboardEvent
  | UiPointerEvent
  | UiHandler<UiPointerEvent>;
`
        : ''
    }`,
    valuesDoc:
      '/** Hooks, functions, contexts and values: the same on every platform. */',
  };
}

function generate(name) {
  const t = TARGETS[name];
  const web = extract(...t.web);
  const rn = extract(...t.rn);
  const isValue = e => e?.kind === 'value' || e?.kind === 'component';
  const fixedValues = Array.isArray(t.values);
  let values = fixedValues
    ? [...t.values]
    : Object.keys(web)
        .filter(
          n =>
            isValue(web[n]) &&
            isValue(rn[n]) &&
            (!(web[n].kind === 'component' && rn[n].kind === 'component') ||
              isContext(n))
        )
        .sort();
  const checkTypes = !Array.isArray(t.types);
  let types = checkTypes
    ? Object.keys(web)
        .filter(n => web[n].kind === 'type' && rn[n]?.kind === 'type')
        .sort()
    : [...t.types];
  const { header, body, valuesDoc } = preamble(name, t);
  mkdirSync(join(root, t.dir), { recursive: true });
  const [contractFile, webFile, nativeFile] = t.files.map(f =>
    join(root, t.dir, f)
  );

  const render = list => {
    const out = [
      header,
      typeof body === 'function'
        ? body(list.length > 0, list.length > 0 || values.length > 0)
        : body,
    ];
    const parts = [];
    if (values.length) {
      parts.push(
        values
          .map(
            n =>
              `export declare const ${n}: typeof Web.${n};` +
              (web[n]?.alsoType && !isContext(n)
                ? `\nexport type ${n} = Web.${n};`
                : '')
          )
          .join('\n')
      );
    }
    if (types.length) {
      parts.push(`export type { ${types.join(', ')} } from '${t.webPkg}';`);
    }
    if (parts.length) out.push(`${valuesDoc}\n${parts.join('\n')}\n`);
    for (const {
      name: c,
      typeParams,
      picked,
      required,
      nullable,
      handlers,
    } of list) {
      const optional = picked.filter(p => !required.includes(p));
      const keepNull = (nullable ?? []).filter(p => picked.includes(p));
      const sharedType = `Shared<typeof Web.${c}, ${optional.map(q).join(' | ') || 'never'}, ${required.map(q).join(' | ') || 'never'}${keepNull.length ? `, ${keepNull.map(q).join(' | ')}` : ''}>`;
      const extra = handlers.length ? ` & { ${handlers.join('; ')} }` : '';
      if (typeParams) {
        // Generic (Table<T>): stays generic, its props those of the web
        // component instantiated at the caller's arguments.
        const names = typeParams.map(p => p.split(/\s/)[0]).join(', ');
        const generic = `SharedOf<Parameters<typeof Web.${c}<${names}>>[0], ${optional.map(q).join(' | ') || 'never'}, ${required.map(q).join(' | ') || 'never'}${keepNull.length ? `, ${keepNull.map(q).join(' | ')}` : ''}>`;
        out.push(
          `/** ${c}: ${picked.length + handlers.length} shared props, generic over ${names}. */\nexport declare const ${c}: <${typeParams.join(', ')}>(props: ${generic}${extra}) => ReturnType<typeof Web.${c}>;\n`
        );
        continue;
      }
      out.push(
        `/** ${c}: ${picked.length + handlers.length} shared props. */\nexport declare const ${c}: ComponentType<${sharedType}${extra}>;\n`
      );
    }
    const text = out.join('\n');
    // SharedOf only where a generic component uses it (noUnusedLocals).
    return text.includes('SharedOf<Parameters')
      ? text
      : text.replace(/\/\/ The same over a props type[\s\S]*?\n\};\n/, '');
  };

  const entry = (pkg, list) => {
    const names = [...values, ...list.map(c => c.name)];
    const lines = [header, `// Every name of ./${t.files[0]}, from ${pkg}.`];
    lines.push(
      names.length
        ? `export {\n${names.map(n => `  ${n},`).join('\n')}\n} from '${pkg}';`
        : 'export {};'
    );
    if (types.length) {
      lines.push(`export type { ${types.join(', ')} } from '${pkg}';`);
    }
    return `${lines.join('\n')}\n`;
  };

  // Verify with tsc, one assignment per name and platform so every failure
  // is reported. An optional prop that fails is dropped; a component, value
  // or type that fails on anything else leaves the contract (pending).
  const debugFile = join(root, 'tests/parity/_generated-check.ts');
  const pending = new Map(); // name -> reason
  let list = componentsOf(web, rn, t.events, t.ownScopes).filter(c => {
    if (c.rnOnlyRequired.length) {
      pending.set(
        c.name,
        `RN requires ${c.rnOnlyRequired.join(', ')}, which web lacks`
      );
      return false;
    }
    return true;
  });
  const contractImport = `../../${t.dir}/${t.files[0].replace(/\.ts$/, '')}`;
  // The innermost line of tsc's elaboration names the actual clash.
  const detailOf = block =>
    block
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean)
      .slice(-1)[0]
      .replace(/import\("[^"]*\/([^"/]+)"\)\./g, '$1.')
      .slice(0, 220);

  for (let round = 0; round < 12; round++) {
    writeFileSync(contractFile, render(list));
    const checks = [
      `import type * as C from '${contractImport}';`,
      `import * as W from '${t.webPkg}';`,
      `import * as N from '${t.rnPkg}';`,
      ...values.flatMap(n => [
        `export const wv_${n}: typeof C.${n} = W.${n};`,
        `export const nv_${n}: typeof C.${n} = N.${n};`,
      ]),
      // A contract type is the web's: shared code builds values of it and
      // hands them to the RN implementation, so it must be assignable to the
      // RN type. Values RN hands back (a hook's result, a callback's
      // arguments) are covered by the value and component checks.
      ...(checkTypes
        ? types.map(n => {
            const params = web[n].typeParams;
            if (!params) {
              return `export const wt_${n} = (v: W.${n}): N.${n} => v;`;
            }
            // Generic: checked for every argument, through its parameters.
            const names = params.map(p => p.split(/\s/)[0]).join(', ');
            return `export const wt_${n} = <${params.join(', ')}>(v: W.${n}<${names}>): N.${n}<${names}> => v;`;
          })
        : []),
      ...list.flatMap(c => [
        `export const w_${c.name}: typeof C.${c.name} = W.${c.name};`,
        `export const n_${c.name}: typeof C.${c.name} = N.${c.name};`,
      ]),
    ];
    writeFileSync(debugFile, `${checks.join('\n')}\n`);
    let output = '';
    try {
      execFileSync(
        join(root, 'node_modules/.bin/tsc'),
        ['--noEmit', '-p', project],
        {
          cwd: root,
          encoding: 'utf8',
          maxBuffer: 1 << 28,
        }
      );
    } catch (error) {
      output = `${error.stdout ?? ''}`;
    }
    const blocks = output
      .split(/\n(?=\S)/)
      .filter(b => b.includes('_generated-check.ts('));
    if (blocks.length === 0) break;
    const failures = new Map(); // name -> Set(props) | null (whole component)
    const dropValues = new Set();
    const dropTypes = new Set();
    for (const block of blocks) {
      const at = /_generated-check\.ts\((\d+),/.exec(block);
      if (!at) continue;
      const line = checks[Number(at[1]) - 1] ?? '';
      const side = /^export const w/.test(line) ? 'web' : 'RN';
      const value = /^export const [wn]v_(\w+)/.exec(line);
      if (value) {
        if (fixedValues) {
          throw new Error(
            `service ${value[1]} differs between the packages:\n${block}`
          );
        }
        dropValues.add(value[1]);
        if (!pending.has(value[1]))
          pending.set(value[1], `${side}: ${detailOf(block)}`);
        continue;
      }
      const type = /^export const [wn]t_(\w+)/.exec(line);
      if (type) {
        dropTypes.add(type[1]);
        if (!pending.has(type[1])) {
          pending.set(
            type[1],
            `type: web's not assignable to RN's: ${detailOf(block)}`
          );
        }
        continue;
      }
      const decl = /^export const [wn]_(\w+):/.exec(line);
      if (!decl) continue;
      const c = decl[1];
      const component = list.find(x => x.name === c);
      if (!component) continue;
      const first = /Types of property '(\w+)' are incompatible/.exec(block);
      const missing = /Property '(\w+)' is missing in type/.exec(block);
      const prop = first?.[1] ?? missing?.[1];
      const optional =
        prop &&
        component.picked.includes(prop) &&
        !component.required.includes(prop);
      if (optional) {
        if (failures.get(c) !== null) {
          failures.set(c, new Set([...(failures.get(c) ?? []), prop]));
        }
      } else {
        failures.set(c, null);
        if (!pending.has(c)) {
          pending.set(
            c,
            `${side}: ${prop ? `\`${prop}\`: ` : ''}${detailOf(block)}`
          );
        }
      }
    }
    values = values.filter(n => !dropValues.has(n));
    types = types.filter(n => !dropTypes.has(n));
    list = list.flatMap(c => {
      if (!failures.has(c.name)) return [c];
      const props = failures.get(c.name);
      if (props === null) return [];
      return [
        {
          ...c,
          picked: c.picked.filter(p => !props.has(p)),
          handlers: c.handlers.filter(h => !props.has(h.split(/[?:]/)[0].replace(/'/g, ''))),
        },
      ];
    });
  }
  rmSync(debugFile, { force: true });

  // A file with nothing in common yet is still a module.
  const moduleText = text =>
    /^export /m.test(text) ? text : `${text}\nexport {};\n`;
  writeFileSync(contractFile, moduleText(render(list)));
  writeFileSync(webFile, moduleText(entry(t.webPkg, list)));
  writeFileSync(nativeFile, moduleText(entry(t.rnPkg, list)));

  // Shared by name but platform-specific by decision: never in the
  // contract. Listed apart from the pending work.
  const platformSpecific = [...pending.keys()].filter(
    n => n in t.platformSpecific
  );
  for (const n of platformSpecific) pending.delete(n);

  const isComponents = name === 'components';
  const doc = [
    isComponents
      ? '# Components not yet in the contract'
      : `# \`${name}\` exports not yet in the contract`,
    '',
    isComponents
      ? 'Generated by `ui/scripts/gen-contract.mjs`. Each is exported by both packages but cannot enter `@sudobility/ui/components` until the reason below is fixed in `@sudobility/components` or `@sudobility/components-rn` (plan phase 1b). Re-run the generator after fixing.'
      : `Generated by \`ui/scripts/gen-contract.mjs ${name}\`. Each is exported by both packages but cannot enter \`@sudobility/ui/${name}\` until the reason below is fixed in \`${t.webPkg}\` or \`${t.rnPkg}\` (plan phase 2). Re-run the generator after fixing. Names only one package exports are in \`docs/building-blocks-audit.md\`.`,
    '',
    isComponents ? '| Component | Why |' : '| Export | Why |',
    '| --- | --- |',
    ...[...pending.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([n, why]) => `| \`${n}\` | ${why.replace(/\|/g, '\\|')} |`),
    '',
  ];
  if (platformSpecific.length) {
    doc.push(
      '## Platform-specific by decision',
      '',
      'Exported by both packages under one name, but deliberately left out of the contract: shared code imports them from the platform package itself.',
      '',
      '| Component | Why |',
      '| --- | --- |',
      ...platformSpecific.map(n => `| \`${n}\` | ${t.platformSpecific[n]} |`),
      ''
    );
  }
  writeFileSync(join(root, t.pendingDoc), doc.join('\n'));
  const props = list.reduce(
    (n, c) => n + c.picked.length + c.handlers.length,
    0
  );
  process.stdout.write(
    `${name}: ${list.length} components, ${props} props, ${values.length} values, ${types.length} types; pending: ${pending.size} (${t.pendingDoc})\n`
  );
}

for (const name of chosen.length ? chosen : Object.keys(TARGETS))
  generate(name);
