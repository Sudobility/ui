import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

// Resolves the package's `exports` the way each bundler does: Metro with the
// `react-native` condition, Vite/Node with `default`. Each subpath must land
// on a different file per platform, both files must exist (the web one as
// its source before a build), and TypeScript must read the contract.

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
  exports: Record<string, string | Record<string, string>>;
  files: string[];
};

const subpaths = Object.entries(pkg.exports).filter(
  (entry): entry is [string, Record<string, string>] =>
    typeof entry[1] === 'object'
);

const resolve = (target: Record<string, string>, conditions: string[]) => {
  for (const [condition, path] of Object.entries(target)) {
    if (condition === 'default' || conditions.includes(condition)) return path;
  }
  throw new Error('no match');
};

const sourceOf = (dist: string) =>
  dist.replace(/^\.\/dist\//, './src/').replace(/\.(d\.ts|js)$/, '.ts');

describe('exports', () => {
  it('has the root, its subpaths, firebase and the component domains', () => {
    expect(subpaths.map(([name]) => name).sort()).toEqual([
      '.',
      './building_blocks',
      './building_blocks/firebase',
      './canvas',
      './components',
      './components/entity',
      './components/ratelimit',
      './components/subscription',
      './components/web3',
      './threed',
    ]);
  });

  for (const [name, target] of subpaths) {
    it(`${name} resolves per platform`, () => {
      // `types` first, so TypeScript always reads the contract.
      expect(Object.keys(target)[0]).toBe('types');
      expect(target.types).toMatch(/contract\.d\.ts$/);
      const native = resolve(target, ['react-native', 'import']);
      const web = resolve(target, ['import', 'browser']);
      expect(native).not.toBe(web);
      expect(native).toMatch(/^\.\/src\/.*\.native\.ts$/);
      expect(web).toMatch(/^\.\/dist\/.*\.web\.js$/);
      expect(existsSync(join(root, native)), native).toBe(true);
      expect(existsSync(join(root, sourceOf(web))), web).toBe(true);
      expect(existsSync(join(root, sourceOf(target.types))), target.types).toBe(
        true
      );
    });
  }

  it('publishes the source Metro reads', () => {
    expect(pkg.files).toContain('src');
    expect(pkg.files).toContain('dist');
  });
});
