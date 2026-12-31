import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SiteContext, useLines, useResource, type SiteState } from './context';
import type { ReactNode } from 'react';

const value = {
  e: { id: 'ssn' },
  d: { matches: [{ edition: 'ssn', caps: { PLAYER_BOX_SCORE: 'AVAILABLE' } }], editions: [] },
} as unknown as SiteState;
const wrapper = ({ children }: { children: ReactNode }) => (
  <SiteContext.Provider value={value}>{children}</SiteContext.Provider>
);
function network() {
  const reads: { url: string; signal: AbortSignal; finish: (r: Response) => void }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(
      (url: string, { signal }: { signal: AbortSignal }) =>
        new Promise<Response>((finish, fail) => {
          reads.push({ url, signal, finish });
          signal.addEventListener('abort', () => fail(new DOMException('Cancelled', 'AbortError')), {
            once: true,
          });
        }),
    ),
  );
  return reads;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe('Season lines during quick navigation', () => {
  it('reuses the pending response across a screen switch, drops it on completion and revalidates later', async () => {
    const reads = network();
    const records = renderHook(() => useLines(), { wrapper });
    records.unmount();
    const rankings = renderHook(() => useLines(), { wrapper });
    expect(reads).toHaveLength(1);
    expect(reads[0].signal.aborted).toBe(false);
    const body = [['match', 'team', 'goal-shooter', 9]];
    await act(async () => reads[0].finish(Response.json(body)));
    await waitFor(() => expect(rankings.result.current.lines).toEqual(body));
    rankings.unmount();
    const later = renderHook(() => useLines(), { wrapper });
    expect(reads).toHaveLength(2);
    await act(async () => reads[1].finish(Response.json([])));
    await waitFor(() => expect(later.result.current.loading).toBe(false));
    later.unmount();
  });
  it('separates history requests, ignores late stale responses and lets failed requests retry', async () => {
    const reads = network();
    const view = renderHook(({ scope }: { scope: 'series' | 'one' }) => useLines(true, scope), {
      wrapper,
      initialProps: { scope: 'one' } as { scope: 'one' | 'series' },
    });
    view.rerender({ scope: 'series' });
    expect(reads.map((r) => r.url)).toEqual([
      '/api/lines?edition=ssn',
      '/api/lines?edition=ssn&history=series',
    ]);
    await act(async () => reads[1].finish(Response.json({ error: 'Try again' }, { status: 503 })));
    await waitFor(() => expect(view.result.current.error).toBe('Try again'));
    act(() => view.result.current.retry());
    expect(reads).toHaveLength(3);
    await act(async () => reads[2].finish(Response.json([['new', 'team', null, 2]])));
    await act(async () => reads[0].finish(Response.json([['old', 'team', null, 1]])));
    await waitFor(() => expect(view.result.current.lines[0]?.[0]).toBe('new'));
    view.unmount();
  });
  it('bounds abandoned summary requests and preserves cancellation for non-shared resources', async () => {
    vi.useFakeTimers();
    const reads = network();
    const view = renderHook(() => useLines(), { wrapper });
    view.unmount();
    const detail = renderHook(() => useResource('/api/matches/test/report'));
    detail.unmount();
    expect(reads[1].signal.aborted).toBe(true);
    expect(reads[0].signal.aborted).toBe(false);
    await act(async () => vi.advanceTimersByTimeAsync(15000));
    expect(reads[0].signal.aborted).toBe(true);
  });
});
