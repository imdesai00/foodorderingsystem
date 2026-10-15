import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { pageOf, usePolling, useShortcuts, useUrlState } from './hooks';

const wrap = (initial: string) => ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[initial]}>{children}</MemoryRouter>;

describe('useUrlState', () => {
  it('reads values from the URL with defaults', () => {
    const { result } = renderHook(() => useUrlState({ status: 'all', q: '', page: '1' }), { wrapper: wrap('/x?status=ready&page=3') });
    expect(result.current[0]).toEqual({ status: 'ready', q: '', page: '3' });
  });
  it('omits default values from the URL and resets the page when a filter changes', () => {
    const { result } = renderHook(() => ({ s: useUrlState({ status: 'all', page: '1' }), loc: useLocation() }), { wrapper: wrap('/x?status=ready&page=3') });
    act(() => result.current.s[1]({ status: 'all' }));
    expect(result.current.loc.search).toBe('');
    act(() => result.current.s[1]({ status: 'pending' }));
    expect(result.current.loc.search).toBe('?status=pending');
    act(() => result.current.s[1]({ page: '2' }));
    expect(result.current.loc.search).toBe('?status=pending&page=2');
  });
  it('pageOf is always a positive integer', () => {
    expect([pageOf('4'), pageOf('0'), pageOf('-2'), pageOf('abc'), pageOf('')]).toEqual([4, 1, 1, 1, 1]);
  });
});

describe('usePolling', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  it('fires on the interval while the tab is visible and not while hidden', () => {
    const cb = vi.fn();
    renderHook(() => usePolling(cb, 30_000));
    vi.advanceTimersByTime(60_000);
    expect(cb).toHaveBeenCalledTimes(2);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    vi.advanceTimersByTime(60_000);
    expect(cb).toHaveBeenCalledTimes(2);
  });
  it('stops when disabled or unmounted', () => {
    const cb = vi.fn();
    const { unmount } = renderHook(() => usePolling(cb, 1000));
    unmount();
    vi.advanceTimersByTime(5000);
    expect(cb).not.toHaveBeenCalled();
    renderHook(() => usePolling(cb, 1000, false));
    vi.advanceTimersByTime(5000);
    expect(cb).not.toHaveBeenCalled();
  });
});

describe('useShortcuts', () => {
  const hit = vi.fn();
  function Probe() {
    useShortcuts({ '/': () => hit('search'), 'g o': () => hit('orders'), '?': () => hit('help') });
    return <input aria-label="field" />;
  }
  beforeEach(() => hit.mockClear());
  it('handles single keys and two-key sequences', () => {
    render(<Probe />);
    fireEvent.keyDown(window, { key: '/' });
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'o' });
    expect(hit.mock.calls.map((c) => c[0])).toEqual(['search', 'orders']);
  });
  it('ignores keys typed into fields, with modifiers, or while a dialog is open', () => {
    render(<Probe />);
    fireEvent.keyDown(screen.getByLabelText('field'), { key: '/' });
    fireEvent.keyDown(window, { key: '/', ctrlKey: true });
    const d = document.createElement('div');
    d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true');
    document.body.appendChild(d);
    fireEvent.keyDown(window, { key: '?' });
    d.remove();
    expect(hit).not.toHaveBeenCalled();
  });
  it('a lone "g" followed by something else does nothing', () => {
    render(<Probe />);
    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'x' });
    expect(hit).not.toHaveBeenCalled();
  });
});
