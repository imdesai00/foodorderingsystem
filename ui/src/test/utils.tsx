import { render, type RenderOptions } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { ReactElement, ReactNode } from 'react';
import { ToastProvider } from '@/context/ToastContext';
import { Toaster } from '@/components/ui';

/** Mounts into a #root element so overlays can mark the app inert, like the real page. */
export function renderUi(ui: ReactElement, opts: { route?: string; toaster?: boolean } & Omit<RenderOptions, 'wrapper' | 'container'> = {}) {
  document.body.innerHTML = '<div id="root"></div>';
  const container = document.getElementById('root')!;
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[opts.route ?? '/']}>
      <ToastProvider>{children}{opts.toaster && <Toaster />}</ToastProvider>
    </MemoryRouter>
  );
  const { route: _r, toaster: _t, ...rest } = opts;
  void _r; void _t;
  return render(ui, { container, wrapper: Wrapper, ...rest });
}
