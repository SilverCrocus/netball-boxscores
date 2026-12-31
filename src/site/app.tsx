import { useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react';
import { canonical, type Account, type Directory, type Edition, type Team } from '../lib/sport/data';
import { href, route } from '../lib/sport/routes';
import { fetchJson, SiteContext, submitJson, useSite, type OpenPanel, type Preference } from './context';
import { LeagueCalendar } from './calendar';
import { CompetitionBar, Footer, Header, Panel } from './navigation';
import { Matches, Finals, Live, CompetitionsPage } from './draw';
import { TeamPage, Teams, PlayerPage, Players } from './profiles';
import { Rankings } from './rankings';
import { Compare } from './compare';
import { MatchPage } from './match';
import { Auth, Settings } from './account';
import { About } from './about';
import { Explore } from './explore';
import { Home, StandingsPage } from './home';
import { Empty } from './common';

const unconfirmed: Team = { id: 'tbc', name: 'To be confirmed', slug: '', aliases: [], abbreviation: 'TBC' };
function PageBody() {
  const { v } = useSite();
  switch (v.page) {
    case '':
      return <Home />;
    case 'explore':
      return <Explore />;
    case 'about':
      return <About />;
    case 'auth/signin':
      return <Auth />;
    case 'auth/signup':
      return <Auth />;
    case 'settings':
      return <Settings />;
    case 'match':
      return <MatchPage />;
    case 'compare/players':
      return <Compare />;
    case 'records':
      return <Rankings />;
    case 'rankings':
      return <Rankings />;
    case 'team':
      return <TeamPage />;
    case 'teams':
      return <Teams />;
    case 'players':
      return <Players />;
    case 'player':
      return <PlayerPage />;
    case 'matches':
      return <Matches />;
    case 'live':
      return <Live />;
    case 'calendar':
      return <LeagueCalendar />;
    case 'competitions':
      return <CompetitionsPage />;
    case 'bracket':
      return <Finals />;
    case 'standings':
    case 'pools':
      return <StandingsPage />;
    default:
      return (
        <div className="card">
          <Empty
            as="h1"
            title="That page couldn’t be found"
            action={
              <a className="solid" href="/">
                Back to scores
              </a>
            }
          />
        </div>
      );
  }
}
function Frame({ panel }: { panel: OpenPanel }) {
  const { v, url } = useSite();
  const showCompetition = ![
    '',
    'explore',
    'competitions',
    'calendar',
    'settings',
    'about',
    'auth/signin',
    'auth/signup',
    'not-found',
  ].includes(v.page);
  return (
    <>
      <Header key={'nav:' + url.href} />
      <main className="shell" id="page" tabIndex={-1} key={url.href}>
        {showCompetition && <CompetitionBar />}
        <PageBody />
      </main>
      <Footer />
      {panel && <Panel type={panel} />}
    </>
  );
}
export function App({
  initial,
  path,
  googleEnabled = false,
}: {
  initial: Directory;
  path: string;
  googleEnabled?: boolean;
}) {
  const [d, setData] = useState(initial);
  const [locationPath, setPath] = useState(path);
  const [panel, open] = useState<OpenPanel>(null);
  const [user, logIn] = useState<Account | null>(null);
  const [ready, setReady] = useState(false);
  const [toast, message] = useState('');
  const url = useMemo(() => new URL(locationPath, canonical), [locationPath]);
  const v = useMemo(() => route(d, url), [d, url]);
  const e = v.edition;
  const teams = useMemo(() => new Map(d.teams.map((t) => [t.id, t])), [d]);
  const club = (id: string | null) => (id && teams.get(id)) || unconfirmed;
  const person = (id: string | null, edition = e.id) =>
    d.players.find((p) => p.id === id && p.edition === edition);
  const link = (page: typeof v.page, target: Edition = e) => href(d, target, page);
  const go = useCallback((path: string, replace = false) => {
    const target = new URL(path, window.location.origin);
    if (target.origin !== window.location.origin) return;
    if (target.href !== window.location.href) {
      if (replace) window.history.replaceState(null, '', target);
      else window.history.pushState(null, '', target);
    }
    open(null);
    setPath(target.pathname + target.search + target.hash);
    window.scrollTo({ top: 0, behavior: 'instant' });
    window.requestAnimationFrame(() => document.getElementById('page')?.focus({ preventScroll: true }));
  }, []);
  useEffect(() => {
    function restore() {
      open(null);
      setPath(location.pathname + location.search + location.hash);
    }
    restore();
    window.addEventListener('popstate', restore);
    window.addEventListener('hashchange', restore);
    const c = new AbortController();
    fetchJson<{ user: Account | null }>('/api/auth/session', { signal: c.signal })
      .then((r) => {
        if (!c.signal.aborted) logIn(r.user);
      })
      .catch(() => {})
      .finally(() => setReady(true));
    return () => {
      window.removeEventListener('popstate', restore);
      window.removeEventListener('hashchange', restore);
      c.abort();
    };
  }, []);
  useEffect(() => {
    if (!url.hash || url.hash.startsWith('#q=')) return;
    const node = document.getElementById(url.hash.slice(1));
    if (!node) return;
    const id = requestAnimationFrame(() => {
      node.scrollIntoView({ block: 'start', behavior: 'instant' });
      if (node.hasAttribute('tabindex')) node.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [url]);
  useEffect(() => {
    document.title = v.title;
    const canonicalLink = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonicalLink)
      canonicalLink.href =
        canonical + url.pathname + (['team', 'player'].includes(v.page) ? '?edition=' + e.id : '');
  }, [v, e.id, url]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => message(''), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    function shortcut(ev: KeyboardEvent) {
      if (
        ev.key === '/' &&
        !ev.metaKey &&
        !ev.ctrlKey &&
        !(ev.target as HTMLElement)?.matches('input,textarea,select,[contenteditable]') &&
        !panel
      ) {
        ev.preventDefault();
        open('search');
      }
    }
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [panel]);
  const hasLive = d.matches.some((m) => m.status === 'LIVE');
  useEffect(() => {
    let pending = false;
    const controller = new AbortController();
    const update = () => {
      if (pending || document.visibilityState !== 'visible') return;
      const near = d.matches.some(
        (m) => m.status === 'SCHEDULED' && Math.abs(Date.parse(m.start) - Date.now()) < 3 * 3600_000,
      );
      if (hasLive || near || Date.now() - last > 300_000) {
        last = Date.now();
        pending = true;
        fetchJson<Directory>('/api/directory', { signal: controller.signal })
          .then((res) => {
            if (!controller.signal.aborted && res.editions.length) setData(res);
          })
          .catch(() => {})
          .finally(() => {
            pending = false;
          });
      }
    };
    let last = Date.now();
    const timer = window.setInterval(update, hasLive ? 15_000 : 45_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [hasLive, d]);
  function navigate(ev: MouseEvent) {
    if (ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button !== 0)
      return;
    const anchor = (ev.target as Element).closest('a');
    if (
      !anchor ||
      anchor.target ||
      anchor.hasAttribute('download') ||
      anchor.getAttribute('href')?.startsWith('#') ||
      anchor.origin !== window.location.origin ||
      anchor.pathname.startsWith('/api/')
    )
      return;
    ev.preventDefault();
    go(anchor.href);
  }
  async function save(type: Preference, id: string) {
    if (!user) return go('/auth/signin?next=' + encodeURIComponent(locationPath));
    const remove = user[type].includes(id);
    try {
      const response = await submitJson<{ user: Account }>(
        '/api/user/' + type,
        type === 'teams' ? { teamId: id } : { matchId: id },
        remove ? 'DELETE' : 'POST',
      );
      logIn(response.user);
      message(
        remove
          ? 'Removed from My CentrePass'
          : type === 'reminders'
            ? 'Added to your match reminders'
            : 'Saved to My CentrePass',
      );
    } catch (err) {
      message((err as Error).message);
    }
  }
  return (
    <SiteContext.Provider
      value={{ d, v, e, url, club, person, link, go, open, user, ready, googleEnabled, logIn, save, message }}
    >
      <div onClick={navigate}>
        <Frame panel={panel} />
        {toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
      </div>
    </SiteContext.Provider>
  );
}
