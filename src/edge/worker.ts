import { eventCalendar } from '../lib/sport/game';
import { ask } from './ask';
import { accountRoute } from './auth';
import { googleEnabled } from './google';
import { type Background, type Bindings, HttpError, json, requireMethod } from './runtime';
import { Sports } from './store';
import { page } from './web';
import { publicResponse } from './public-response';
import {
  canSchedule,
  canonical,
  editionPath,
  isResult,
  stageName,
  type Directory,
  type Fixture,
} from '../lib/sport/data';
import { directorySearch, landing, playerUrl, teamUrl } from '../lib/sport/routes';
import { buildSecurityHeaders } from '../lib/security-headers';

function publicMatch(d: Directory, m: Fixture) {
  return {
    id: m.id,
    competitionId: m.edition,
    scheduledAt: m.start,
    timeUnderReview: m.timeUnderReview ?? false,
    shootout: m.shootout ?? null,
    venue: m.venue,
    status: m.status,
    resultQuality: m.quality,
    scoreAvailable: m.hs !== null && m.aws !== null,
    homeScore: m.hs,
    awayScore: m.aws,
    round: m.round,
    roundLabel: stageName(m),
    finalCode: m.final,
    currentQuarter: m.period,
    currentTime: m.clock,
    homeTeam: d.teams.find((t) => t.id === m.home),
    awayTeam: d.teams.find((t) => t.id === m.away),
    homeTeamId: m.home,
    awayTeamId: m.away,
  };
}
async function readiness(api: Sports) {
  const before = Date.now();
  const { db, analytics, account } = await api.query<{ db: boolean; analytics: boolean; account: boolean }>(
    `
    select json_build_object(
      'db',json_array_length(centrepass_web.directory()->'matches')>0,
      'analytics',json_array_length(centrepass_web.lines(null))>0,
      'account',centrepass_web.account('') is null
        and has_function_privilege(current_user,'centrepass_web.take_inference()','EXECUTE')
        and (not $1::boolean or coalesce(has_function_privilege(current_user,
          to_regprocedure('centrepass_web.google_login(text,text,text,boolean)'), 'EXECUTE'),false))) as result`,
    [googleEnabled(api)],
  );
  const ready = db && analytics && account;
  return json(
    {
      status: ready ? 'ready' : 'degraded',
      type: 'readiness',
      timestamp: new Date().toISOString(),
      release: { commit: api.env.RELEASE },
      runtime: 'cloudflare',
      checks: {
        database: { ok: db, latencyMs: Date.now() - before },
        analytics: {
          enabled: true,
          ok: analytics,
          state: analytics ? 'healthy' : 'unhealthy',
          satisfiesReadiness: analytics,
        },
        statsOperations: {
          enabled: true,
          ok: account,
          state: account ? 'healthy' : 'unhealthy',
          satisfiesReadiness: account,
        },
        worker: { ok: true, mode: 'request-driven', state: 'healthy', satisfiesReadiness: true },
      },
    },
    ready ? 200 : 503,
  );
}

async function publicData(api: Sports) {
  const path = api.url.pathname,
    params = api.url.searchParams;
  if (path === '/api/health')
    return json({
      status: 'ok',
      type: 'liveness',
      timestamp: new Date().toISOString(),
      runtime: 'cloudflare',
      release: { commit: api.env.RELEASE },
    });
  if (['/api/readiness', '/api/worker-health', '/api/ready'].includes(path)) return readiness(api);
  const event = /^\/api\/matches\/([\w-]+)\/(events|report|calendar\.ics)$/.exec(path);
  if (
    !event &&
    ![
      '/api/directory',
      '/api/teams',
      '/api/search',
      '/api/matches',
      '/api/today-matches',
      '/api/live-status',
      '/api/lines',
    ].includes(path)
  ) {
    throw new HttpError(404, 'Page unavailable.');
  }
  const d = await api.data();
  if (path === '/api/directory') return json(d);
  const series = params.get('competitionSlug'),
    slug = params.get('editionSlug');
  if (Boolean(series) !== Boolean(slug))
    throw new HttpError(400, 'Specify the competition and season together.');
  const e = series
    ? d.editions.find((e) => e.series === series && e.slug === slug)
    : params.has('edition')
      ? d.editions.find((e) => e.id === params.get('edition'))
      : params.has('season')
        ? d.editions.find(
            (e) => e.series === 'suncorp-super-netball' && String(e.season) === params.get('season'),
          )
        : landing(d);
  if (!e) throw new HttpError(404, 'Competition unavailable.');
  const matches = d.matches.filter((m) => m.edition === e.id);
  if (event) {
    const m = d.matches.find((m) => m.id === event[1]);
    if (event[2] === 'calendar.ics' && m && canSchedule(m)) {
      return new Response(eventCalendar(d, m), {
        headers: {
          'Content-Type': 'text/calendar; charset=utf-8',
          'Content-Disposition': 'attachment; filename="centrepass-' + m.id + '.ics"',
          'Cache-Control': 'no-store',
        },
      });
    }
    if (
      !m ||
      m.shootout === 'pending' ||
      m.quality === 'UNOFFICIAL_FINAL' ||
      !['LIVE', 'COMPLETED'].includes(m.status) ||
      event[2] === 'calendar.ics'
    )
      throw new HttpError(404, 'Match unavailable.');
    const detail = await api.detail(m);
    if (event[2] === 'report') return json(detail);
    const events = [
      ...(detail.flow ?? []).map(
        ([period, periodSeconds, homeScore, awayScore, scorePoints, playerId, teamId]) => ({
          period,
          periodSeconds,
          scorePoints,
          homeScore,
          awayScore,
          playerId,
          teamId,
          type: scorePoints ? 'score' : 'miss',
        }),
      ),
      ...(detail.events ?? []).map(([period, periodSeconds, type, playerId, teamId]) => ({
        period,
        periodSeconds,
        type,
        playerId,
        teamId,
      })),
    ]
      .filter(
        (x) =>
          (!params.has('quarter') || x.period === Number(params.get('quarter'))) &&
          (!params.has('teamId') || x.teamId === params.get('teamId')) &&
          (!params.has('eventType') || x.type === params.get('eventType')),
      )
      .sort((a, b) => b.period - a.period || b.periodSeconds - a.periodSeconds);
    const offset = Math.max(0, Number(params.get('cursor')) || 0);
    return json({
      events: events.slice(offset, offset + 75),
      nextCursor: events.length > offset + 75 ? String(offset + 75) : null,
    });
  }
  if (path === '/api/lines') {
    const history = params.get('history');
    if (history === 'all' || history === 'series') {
      const editions = d.editions.filter(
        (ed) =>
          (ed.series === e.series || history === 'all') &&
          d.matches.some(
            (m) => m.edition === ed.id && isResult(m) && (m.caps.TEAM_BOX_SCORE || m.caps.PLAYER_BOX_SCORE),
          ),
      );
      return json((await Promise.all(editions.map((edition) => api.lines(edition)))).flat());
    }
    return json(await api.lines(e));
  }
  if (path === '/api/teams')
    return json(d.teams.filter((t) => d.entries.some((x) => x.edition === e.id && x.team === t.id)));
  if (path === '/api/search') {
    const query = params.get('q')?.trim() ?? '';
    if (query.length > 180) throw new HttpError(400, 'Search text is too long.');
    return json(query.length < 2 ? { players: [], matches: [], teams: [] } : directorySearch(d, query, e));
  }
  if (path === '/api/today-matches') {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: e.zone });
    return json(
      d.matches
        .filter((m) => today.format(new Date(m.start)) === today.format(new Date()))
        .map((m) => publicMatch(d, m)),
    );
  }
  if (path === '/api/live-status')
    return json({
      hasLive: d.matches.some((m) => m.status === 'LIVE'),
      nextMatchAt:
        d.matches.filter((m) => m.status === 'SCHEDULED' && Date.parse(m.start) > Date.now()).at(-1)?.start ??
        null,
    });
  const groups = new Map<string, ReturnType<typeof publicMatch>[]>();
  for (const m of matches.filter(isResult)) {
    const day = m.start.slice(0, 10);
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day)!.push(publicMatch(d, m));
  }
  return json({
    groups: [...groups].map(([date, matches]) => ({ date, matches })),
    nextCursor: null,
    upcoming:
      params.get('includeUpcoming') === 'true'
        ? matches
            .filter((m) => m.status === 'SCHEDULED')
            .reverse()
            .map((m) => publicMatch(d, m))
        : undefined,
  });
}

function sitemap(d: Directory) {
  const paths = [
    '/',
    '/standings',
    '/matches',
    '/teams',
    '/players',
    '/competitions',
    '/calendar',
    '/records',
    '/rankings',
    '/compare/players',
    '/explore',
    '/about',
  ];
  for (const e of d.editions) {
    const teams = d.entries.filter((x) => x.edition === e.id).map((x) => x.team);
    paths.push(
      editionPath(e),
      ...['matches', 'standings', 'teams', 'players'].map((key) => editionPath(e, key)),
      ...d.teams.filter((t) => teams.includes(t.id)).map((t) => teamUrl(t, e)),
    );
  }
  paths.push(...d.matches.map((m) => '/match/' + m.id), ...d.players.map(playerUrl));
  return new Response(
    '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      [...new Set(paths)]
        .map((path) => '<url><loc>' + canonical + encodeURI(path).replaceAll('&', '&amp;') + '</loc></url>')
        .join('') +
      '</urlset>',
    { headers: { 'Content-Type': 'application/xml; charset=utf-8' } },
  );
}

async function dispatch(api: Sports) {
  const { url, request } = api;
  const path = url.pathname;
  if (
    url.hostname === 'centrepass.io' ||
    (url.hostname === 'www.centrepass.io' && url.protocol !== 'https:')
  ) {
    return Response.redirect(canonical + url.pathname + url.search, 308);
  }
  if (path === '/api/stats/query') return ask(api);
  if (path.startsWith('/api/user/') || path.startsWith('/api/auth/')) return accountRoute(api);
  requireMethod(request, 'GET', 'HEAD');
  if (path.startsWith('/api/')) return publicData(api);
  if (path === '/robots.txt')
    return new Response(
      'User-agent: *\n' +
        (url.hostname === 'www.centrepass.io'
          ? 'Allow: /\nDisallow: /api/\nDisallow: /auth/\nDisallow: /settings\nSitemap: ' +
            canonical +
            '/sitemap.xml\n'
          : 'Disallow: /\n'),
    );
  if (path === '/sitemap.xml') return sitemap(await api.data());
  if (path === '/favicon.ico') return api.asset('/centrepass/mark.svg');
  if (path.startsWith('/_reports/') || path.startsWith('/_centrepass/') || path.startsWith('/admin/'))
    throw new HttpError(404, 'Page unavailable.');
  if (path.startsWith('/assets/') || path.startsWith('/flags/') || path.startsWith('/centrepass/'))
    return api.asset(path);
  return page(api);
}

const handler = {
  async fetch(request: Request, env: Bindings, ctx: Background) {
    const api = new Sports(request, env, ctx);
    const dev = ['localhost', '127.0.0.1', '[::1]'].includes(api.url.hostname);
    let response: Response;
    try {
      response = await publicResponse(api, () => dispatch(api));
    } catch (err) {
      const expected = err instanceof HttpError;
      if (!expected)
        console.error(
          'Request failed',
          err instanceof Error ? err.name : 'Unknown',
          typeof err === 'object' && err && 'code' in err ? String(err.code).slice(0, 12) : '',
          dev && err instanceof Error ? err.stack?.split('\n').slice(0, 3).join(' ') : '',
        );
      const status = expected ? err.status : 503;
      const message = expected
        ? err.message
        : 'CentrePass is temporarily unavailable. Please try again shortly.';
      response = json({ error: message }, status, status === 429 ? { 'Retry-After': '60' } : {});
      if (!api.url.pathname.startsWith('/api/') && !expected) {
        response = new Response(
          '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CentrePass</title><main style="font:18px system-ui;margin:10vw"><h1>Scores temporarily unavailable</h1><p>We couldn’t load the latest match data.</p><a href="/">Try again</a></main></html>',
          {
            status: 503,
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Retry-After': '30',
              'Cache-Control': 'no-store',
            },
          },
        );
      }
    } finally {
      api.close();
    }
    const headers = new Headers(response.headers);
    if (api.catalogueState) {
      headers.set('Server-Timing', 'directory;dur=' + api.catalogueMs + ';desc="' + api.catalogueState + '"');
    }
    if (api.renderState) headers.append('Server-Timing', 'render;desc="' + api.renderState + '"');
    for (const { key, value } of buildSecurityHeaders(dev ? 'development' : 'production')) {
      if (dev && key === 'Content-Security-Policy') continue;
      headers.set(
        key,
        key === 'Content-Security-Policy'
          ? value.replace("script-src 'self' 'unsafe-inline'", "script-src 'self'")
          : value,
      );
    }
    if (api.url.pathname === '/api/auth/callback/google') headers.set('Referrer-Policy', 'no-referrer');
    return new Response(request.method === 'HEAD' ? null : response.body, {
      status: response.status,
      headers,
    });
  },
};
export default handler;
