import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ComponentProps, CSSProperties } from 'react';
import type { ViewStyle } from 'react-native';
import { describe, expect, it } from 'vitest';

import type { ActionMenu, ContentLayout } from '../src/components/contract';

// `ContentLayout contentContainerStyle` is the style object of the platform
// the code runs on: tsc (part of `verify`) holds the contract to taking
// React Native's `ViewStyle` and React's `CSSProperties`, and the contract
// stays free of React Native's types (a web app does not install them).

type ContentStyle = NonNullable<
  ComponentProps<typeof ContentLayout>['contentContainerStyle']
>;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('the components contract', () => {
  it("takes each platform's style object as contentContainerStyle", () => {
    const native: ViewStyle = {
      paddingBottom: 34,
      shadowOffset: { width: 0, height: 1 },
      transform: [{ translateY: 2 }],
    };
    const web: CSSProperties = { paddingBottom: 34, overflowY: 'auto' };
    const styles: ContentStyle[] = [native, web, { paddingBottom: 24 }];
    expect(styles).toHaveLength(3);
    // @ts-expect-error a style is an object, not a class name
    const wrong: ContentStyle = 'p-4';
    expect(wrong).toBe('p-4');
  });

  it('does not read React Native types', () => {
    const contract = readFileSync(
      join(root, 'src/components/contract.ts'),
      'utf8'
    );
    expect(contract).not.toMatch(/from 'react-native'/);
    expect(contract).not.toMatch(/from '@sudobility\/components-rn/);
    expect(contract).toContain("| 'contentContainerStyle'");
  });

  it("carries ActionMenu's escapeScope", () => {
    const scope: ComponentProps<typeof ActionMenu>['escapeScope'] = 'menu';
    expect(scope).toBe('menu');
  });
});
