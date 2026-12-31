import { renderToString } from 'react-dom/server.edge';
import { App } from '../site/app';
import { canonical } from '../lib/sport/data';
import { route } from '../lib/sport/routes';
import type { Sports } from './store';
import { googleEnabled } from './google';

const escapeHtml = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
export async function page(api: Sports) {
  const { url } = api;
  const [d, raw] = await Promise.all([api.data(), api.asset('/index.html').then((r) => r.text())]);
  if (!d.editions.length) throw new Error('No published data');
  const v = route(d, url);
  if (v.match && url.searchParams.has('edition') && url.searchParams.get('edition') !== v.match.edition) {
    const target = new URL(url);
    target.searchParams.set('edition', v.match.edition);
    return Response.redirect(target.href, 308);
  }
  const endpoint =
    canonical + url.pathname + (['player', 'team'].includes(v.page) ? '?edition=' + v.edition.id : '');
  const noIndex =
    ['not-found', 'auth/signin', 'auth/signup', 'settings'].includes(v.page) ||
    url.hostname !== 'www.centrepass.io';
  const tags =
    '<title>' +
    escapeHtml(v.title) +
    '</title>' +
    '<link rel="canonical" href="' +
    escapeHtml(endpoint) +
    '"/>' +
    '<meta property="og:title" content="' +
    escapeHtml(v.title) +
    '"/>' +
    '<meta property="og:url" content="' +
    escapeHtml(endpoint) +
    '"/>' +
    '<meta property="og:image" content="' +
    canonical +
    '/centrepass/ask.webp"/>' +
    (v.page === ''
      ? '<link rel="preload" as="image" fetchpriority="high" href="/centrepass/ask.webp"/>'
      : '') +
    (noIndex ? '<meta name="robots" content="noindex"/>' : '');
  const google = googleEnabled(api);
  const html = renderToString(<App initial={d} path={url.pathname + url.search} googleEnabled={google} />);
  const data = JSON.stringify(d)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026');
  const document = raw
    .replace(/<title>.*?<\/title>/, () => tags)
    .replace(
      '<div id="app"></div>',
      () =>
        `<div id="app"${google ? ' data-google' : ''}>${html}</div>` +
        '<script type="application/json" id="score-data">' +
        data +
        '</script>',
    );
  return new Response(document, {
    status: v.page === 'not-found' ? 404 : 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private,no-cache' },
  });
}
