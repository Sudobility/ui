/**
 * Every string the components show, in English. A host app overrides any of
 * them through `__Pascal__UiProvider texts` (usually built from its i18n);
 * the components never import an i18n library.
 *
 * Group texts by area (`projects`, `settings`, ...). A text that takes values
 * uses `{name}` placeholders and is filled with `fill()`.
 */
export interface __Pascal__Texts {
  common: {
    loading: string;
    retry: string;
  };
}

export const DEFAULT___CONST___TEXTS: __Pascal__Texts = {
  common: {
    loading: 'Loading…',
    retry: 'Try again',
  },
};

/** Fill `{name}` placeholders in a text. */
export function fill(
  text: string,
  values: Record<string, string | number>
): string {
  return text.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in values ? String(values[key]) : match
  );
}

/** Picks the `<key>One` or `<key>Other` text for a count, filling `{count}`. */
export function plural(
  count: number,
  one: string,
  other: string,
  values: Record<string, string | number> = {}
): string {
  return fill(count === 1 ? one : other, { ...values, count });
}

/** Deep partial, for overriding some texts of some groups. */
export type __Pascal__TextsOverride = {
  [G in keyof __Pascal__Texts]?: Partial<__Pascal__Texts[G]>;
};

export function mergeTexts(
  overrides: __Pascal__TextsOverride | undefined
): __Pascal__Texts {
  if (!overrides) return DEFAULT___CONST___TEXTS;
  const merged = { ...DEFAULT___CONST___TEXTS } as Record<string, object>;
  for (const [group, values] of Object.entries(overrides)) {
    merged[group] = {
      ...(DEFAULT___CONST___TEXTS as unknown as Record<string, object>)[group],
      ...values,
    };
  }
  return merged as unknown as __Pascal__Texts;
}
