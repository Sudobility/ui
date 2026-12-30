#!/usr/bin/env node
// Extracts the public API of a component package from its own sources, with
// that repo's own tsconfig and node_modules, so every type resolves as it
// does there: for each export of each entry, whether it is a component and
// the props it takes (name, optional, type, and where the prop is declared).
//
//   node scripts/extract-api.mjs <repo> <subpath>=<entry file> ... > api.json
//
// Used by scripts/audit.mjs; the output is not committed.

import { createRequire } from 'node:module';
import { relative, resolve } from 'node:path';
import process from 'node:process';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const [repoArg, ...entryArgs] = process.argv.slice(2);
if (!repoArg || entryArgs.length === 0) {
  process.stderr.write(
    'usage: extract-api.mjs <repo> <subpath>=<entry> [...]\n'
  );
  process.exit(2);
}
const repo = resolve(repoArg);
const entries = entryArgs.map(arg => {
  const at = arg.indexOf('=');
  return { subpath: arg.slice(0, at), file: resolve(repo, arg.slice(at + 1)) };
});

const configPath = ts.findConfigFile(repo, ts.sys.fileExists, 'tsconfig.json');
const parsed = ts.getParsedCommandLineOfConfigFile(
  configPath,
  {},
  { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} }
);
const program = ts.createProgram({
  // The project's ambient declarations too (nativewind-env.d.ts adds
  // className to React Native's props), as its own tsc sees them.
  rootNames: [
    ...entries.map(e => e.file),
    ...parsed.fileNames.filter(f => f.endsWith('.d.ts')),
  ],
  options: { ...parsed.options, noEmit: true },
});
const checker = program.getTypeChecker();

const MAX_TYPE = 240;
const LITERAL_UNION =
  /^(?:"[^"]*"|-?\d+(?:\.\d+)?|string|number|boolean|true|false|null|undefined)(?: \| (?:"[^"]*"|-?\d+(?:\.\d+)?|string|number|boolean|true|false|null|undefined))*$/;
const typeText = type => {
  const text = checker.typeToString(
    type,
    undefined,
    ts.TypeFormatFlags.NoTruncation |
      ts.TypeFormatFlags.UseAliasDefinedOutsideCurrentScope
  );
  // A union of literals and primitives is kept whole however long: the
  // contract generator compares and intersects its members, and a cut one
  // loses them (Box `as` has 35 elements).
  if (text.length <= MAX_TYPE || LITERAL_UNION.test(text)) return text;
  return `${text.slice(0, MAX_TYPE)}…`;
};

// Where a prop is declared: `own` (the repo's src), or the package it comes
// from (`react`, `react-native`, `@radix-ui/react-dialog`, …).
const origin = symbol => {
  const decl = symbol.declarations?.[0];
  if (!decl) return 'synthetic';
  const file = decl.getSourceFile().fileName;
  const nm = file.lastIndexOf('/node_modules/');
  if (nm === -1) {
    return file.startsWith(repo) ? 'own' : relative(repo, file);
  }
  const rest = file.slice(nm + '/node_modules/'.length).split('/');
  const pkg = rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0];
  return pkg === '@types' ? `@types/${rest[1]}` : pkg;
};

const signaturesOf = type => [
  ...type.getCallSignatures(),
  ...type.getConstructSignatures(),
];

const propsOf = (type, at) => {
  const sigs = signaturesOf(type);
  if (sigs.length === 0) return null;
  const param = sigs[0].getParameters()[0];
  if (!param) return [];
  let props = checker.getTypeOfSymbolAtLocation(param, at);
  // A class component's construct signature takes props too.
  props = checker.getApparentType(props);
  const describe = (prop, optional) => ({
    name: prop.getName(),
    optional: optional || (prop.flags & ts.SymbolFlags.Optional) !== 0,
    type: typeText(checker.getTypeOfSymbolAtLocation(prop, at)),
    from: origin(prop),
  });
  // Props that are a union of forms (`{ data, renderItem } | { children }`):
  // every member's props, optional unless all members have them, since the
  // union's own properties are only those common to all.
  if (props.isUnion()) {
    const members = props.types.map(t => checker.getPropertiesOfType(t));
    const seen = new Map();
    for (const list of members) {
      for (const prop of list) {
        if (seen.has(prop.getName())) continue;
        const everywhere = members.every(l =>
          l.some(q => q.getName() === prop.getName())
        );
        seen.set(prop.getName(), describe(prop, !everywhere));
      }
    }
    return [...seen.values()];
  }
  return checker.getPropertiesOfType(props).map(prop => describe(prop, false));
};

// Props typed with a string index signature (`Record<string, any>`): the
// component takes any props, e.g. a stand-in that renders nothing.
const openProps = (type, at) => {
  const sigs = signaturesOf(type);
  const param = sigs[0]?.getParameters()[0];
  if (!param) return false;
  const props = checker.getApparentType(
    checker.getTypeOfSymbolAtLocation(param, at)
  );
  return Boolean(checker.getIndexInfoOfType(props, ts.IndexKind.String));
};

const isComponentName = name => /^[A-Z]/.test(name);

const out = { repo, entries: {} };
for (const { subpath, file } of entries) {
  const source = program.getSourceFile(file);
  if (!source) {
    process.stderr.write(`missing entry ${file}\n`);
    continue;
  }
  const moduleSymbol = checker.getSymbolAtLocation(source);
  const exports = moduleSymbol ? checker.getExportsOfModule(moduleSymbol) : [];
  const list = {};
  for (const exported of exports) {
    const name = exported.getName();
    const symbol =
      exported.flags & ts.SymbolFlags.Alias
        ? checker.getAliasedSymbol(exported)
        : exported;
    const isValue = (symbol.flags & ts.SymbolFlags.Value) !== 0;
    const isType =
      (symbol.flags & (ts.SymbolFlags.Type | ts.SymbolFlags.Interface)) !== 0;
    const entry = { kind: isValue ? 'value' : isType ? 'type' : 'other' };
    // An enum or class: a value that names a type too.
    if (isValue && isType) entry.alsoType = true;
    // A generic type's parameters, as written (`T extends string`), so a
    // check can name it with arguments.
    if (isType) {
      const decl = symbol.declarations?.find(
        d => ts.isInterfaceDeclaration(d) || ts.isTypeAliasDeclaration(d)
      );
      if (decl?.typeParameters?.length) {
        entry.typeParams = decl.typeParameters.map(tp => tp.getText());
      }
    }
    if (isValue && isComponentName(name)) {
      const decl = symbol.valueDeclaration ?? symbol.declarations?.[0];
      if (decl) {
        const type = checker.getTypeOfSymbolAtLocation(symbol, decl);
        const props = propsOf(type, decl);
        if (props) {
          entry.kind = 'component';
          entry.props = props;
          // A generic component (Table<T>): its parameters as written, so
          // the contract can stay generic.
          const fn = ts.isFunctionDeclaration(decl)
            ? decl
            : ts.isVariableDeclaration(decl) &&
                decl.initializer &&
                (ts.isArrowFunction(decl.initializer) ||
                  ts.isFunctionExpression(decl.initializer))
              ? decl.initializer
              : null;
          if (fn?.typeParameters?.length) {
            entry.typeParams = fn.typeParameters.map(tp => tp.getText());
          }
          if (openProps(type, decl)) entry.open = true;
        }
        entry.file = relative(repo, decl.getSourceFile().fileName);
      }
    }
    list[name] = entry;
  }
  out.entries[subpath] = list;
}
process.stdout.write(`${JSON.stringify(out)}\n`);
