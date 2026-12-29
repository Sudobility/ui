import type { ReactElement, ReactNode } from 'react';
import { render, type RenderOptions } from '@testing-library/react';
import { __Pascal__UiProvider, type __Pascal__UiHost } from '../src';

/**
 * Renders inside the provider, as a host app would. The provider is RTL's
 * `wrapper`, so `rerender` keeps it (and the component's state).
 */
export function renderWithHost(
  ui: ReactElement,
  host: __Pascal__UiHost = {},
  options?: Omit<RenderOptions, 'wrapper'>
) {
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <__Pascal__UiProvider {...host}>{children}</__Pascal__UiProvider>
  );
  return render(ui, { ...options, wrapper: Wrapper });
}
