import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { Account, Directory, Edition, Player, Team, WireLine } from '../lib/sport/data';
import type { Page, View } from '../lib/sport/routes';

export type Preference = 'teams' | 'favorites' | 'reminders';
export type OpenPanel = 'search' | 'competitions' | 'more' | null;
export type SiteState = {
  d: Directory;
  v: View;
  e: Edition;
  url: URL;
  club: (id: string | null) => Team;
  person: (id: string | null, edition?: string) => Player | undefined;
  link: (page: Page, e?: Edition) => string;
  go: (path: string, replace?: boolean) => void;
  open: (panel: OpenPanel) => void;
  user: Account | null;
  ready: boolean;
  googleEnabled: boolean;
  logIn: (user: Account | null) => void;
  save: (type: Preference, id: string) => void;
  message: (text: string) => void;
};
export const SiteContext = createContext<SiteState | null>(null);
export function useSite() {
  const state = useContext(SiteContext);
  if (!state) throw new Error('Missing site context');
  return state;
}
export async function fetchJson<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, options);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data)
    throw new Error(
      typeof data?.error === 'string' ? data.error : 'Unable to load these details. Please try again.',
    );
  return data;
}
export function submitJson<T>(path: string, body: unknown, method = 'POST') {
  return fetchJson<T>(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
type Resource<T> = { key: string; value?: T; error?: string };
type Read<T> = (key: string, options: { signal: AbortSignal }) => Promise<T>;

// Public box scores are used by several screens. Keep only a pending read for
// the exact edition and history scope, never its result or any account data.
// A tap that changes screens unsubscribes the old component immediately but
// allows the next view to receive the same response. Effects run in the browser.
const pendingLines = new Map<string, Promise<WireLine[]>>();
function readLines(key: string) {
  const request = pendingLines.get(key);
  if (request) return request;
  const controller = new AbortController();
  const expiry = window.setTimeout(() => controller.abort(), 15000);
  const pending = fetchJson<WireLine[]>(key, { signal: controller.signal }).finally(() => {
    window.clearTimeout(expiry);
    pendingLines.delete(key);
  });
  pendingLines.set(key, pending);
  return pending;
}

export function useResource<T>(key: string | undefined, pollMs = 0, read: Read<T> = fetchJson) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<Resource<T>>();
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    let pending = false;
    const load = () => {
      if (pending) return;
      pending = true;
      return read(key, { signal: controller.signal })
        .then((value) => {
          if (!controller.signal.aborted) setState({ key, value });
        })
        .catch((error) => {
          if (!controller.signal.aborted) setState({ key, error: error.message });
        })
        .finally(() => {
          pending = false;
        });
    };
    void load();
    const timer = pollMs
      ? window.setInterval(() => {
          if (document.visibilityState === 'visible') void load();
        }, pollMs)
      : undefined;
    return () => {
      controller.abort();
      if (timer) window.clearInterval(timer);
    };
  }, [key, revision, pollMs, read]);
  const active = state?.key === key ? state : undefined;
  return {
    value: active?.value,
    error: active?.error,
    loading: Boolean(key && !active),
    retry: () => {
      setState(undefined);
      setRevision((v) => v + 1);
    },
  };
}
export function useLines(enabled = true, history: 'all' | 'series' | 'one' = 'one') {
  const { d, e } = useSite();
  const stats = d.matches.some(
    (m) =>
      (m.edition === e.id ||
        history === 'all' ||
        (history === 'series' && d.editions.some((o) => o.id === m.edition && o.series === e.series))) &&
      (m.caps.PLAYER_BOX_SCORE || m.caps.TEAM_BOX_SCORE),
  );
  const resource = useResource<WireLine[]>(
    stats && enabled
      ? '/api/lines?edition=' + e.id + (history === 'one' ? '' : '&history=' + history)
      : undefined,
    0,
    readLines,
  );
  const lines = useMemo(() => resource.value ?? [], [resource.value]);
  return { ...resource, lines, stats };
}
