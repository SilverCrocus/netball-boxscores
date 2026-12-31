import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, type Browser, type Locator } from 'playwright';

// Public journeys only. Anonymous browser contexts, no credentials, no writes to
// account data, and an explicit season so this works after the next draw opens.
const origin = new URL(process.env.CP_SITE_URL || 'http://127.0.0.1:4174');
const local = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
if ((!local && origin.origin !== 'https://www.centrepass.io') || origin.username || origin.password)
  throw Error('Choose a local CentrePass instance or the production website.');
const ssn = '/competitions/suncorp-super-netball/2026';
const cup = '/competitions/constellation-cup/2026';

async function check(browser: Browser, mobile: boolean) {
  const label = mobile ? 'Phone' : 'Desktop';
  const context = await browser.newContext({
    baseURL: origin.origin,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 956 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce',
    timezoneId: 'Australia/Sydney',
    acceptDownloads: true,
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors: string[] = [];
  const requests: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message.split('\n')[0].slice(0, 100)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 130));
  });
  page.on('request', (req) => {
    const u = new URL(req.url());
    if (u.origin === origin.origin) requests.push(u.pathname + u.search);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(res.status() + ' ' + new URL(res.url()).pathname);
  });
  const click = (item: Locator) => (mobile ? item.tap() : item.click());
  const button = (name: RegExp | string) => page.getByRole('button', { name, exact: true });
  const main = page.getByRole('main');
  const question = page.getByRole('textbox', { name: 'Ask a question about netball' });
  const verify = async (what: string) => {
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'Page overflow on ' + what,
    );
    assert.deepEqual(errors, []);
    console.log(label + ' passed ' + what);
  };
  const visit = async (path: string) => {
    const session = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/auth/session');
    const r = await page.goto(path, { waitUntil: 'domcontentloaded' });
    assert.equal(r?.status(), 200);
    await session;
  };
  const figure = async (n: number) => {
    await main
      .locator('.big-value strong')
      .filter({ hasText: new RegExp('^' + n + '$') })
      .first()
      .waitFor();
  };
  const ask = async (q: string) => {
    await question.fill(q);
    await click(button('Ask CentrePass'));
    await page.waitForURL((u) => new URLSearchParams(u.hash.slice(1)).get('q') === q);
  };
  try {
    await visit(ssn);
    await click(button('Most goals this season'));
    await figure(810);
    await ask('How many goals did Grace Nweke score in 2026?');
    await figure(667);
    assert.equal(await main.locator('.stat-chart a.bar').count(), 14);
    assert.ok(!requests.some((s) => s.includes('Nweke') || s.includes('?q=')));
    await verify('home search, match evidence and private URL fragment');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await figure(667);
    await click(button(/^Change season/));
    await click(page.locator('.seasons a').getByText('2025', { exact: true }));
    await page.waitForURL((u) => u.pathname.includes('/2025/') && u.hash.includes('2025'));
    await main.locator('.stat-feature').waitFor();
    assert.equal(await question.inputValue(), 'How many goals did Grace Nweke score in 2025?');
    await page.goBack();
    await figure(667);
    await click(main.locator('.stat-chart a.bar').first());
    await main.getByRole('heading', { name: 'Box score', exact: true }).waitFor();
    await click(main.getByRole('group', { name: 'Period', exact: true }).getByRole('button', { name: 'Q2' }));
    await main.locator('[aria-label="Period"] [aria-pressed=true]').filter({ hasText: 'Q2' }).waitFor();
    await click(main.getByRole('link', { name: 'Play by play', exact: true }));
    await main.locator('.plays li').first().waitFor();
    await main.getByLabel('Type of play').selectOption('score');
    await main.locator('.plays li').first().waitFor();
    await verify('shared answer, previous season, back, period and scoring filters');
    await click(main.getByRole('link', { name: 'Court', exact: true }));
    await main.getByRole('heading', { name: 'Score replay' }).waitFor();
    const slider = main.getByLabel('Play number');
    const previous = await slider.inputValue();
    await click(button((await button('Next play').isEnabled()) ? 'Next play' : 'Previous play'));
    assert.notEqual(await slider.inputValue(), previous);
    await click(button('Search players, teams and matches'));
    await page.getByRole('searchbox').fill('Grace Nweke');
    await click(page.locator('.search-result').filter({ hasText: 'Grace Nweke' }).first());
    await main
      .locator('h1')
      .getByText('Grace Nweke', { exact: true })
      .or(main.locator('h1').filter({ hasText: 'Grace Nweke' }))
      .first()
      .waitFor();
    await click(
      main
        .locator('.also-in a')
        .filter({ hasText: /Constellation Cup.*2026|2026.*Constellation Cup/ })
        .first(),
    );
    await page.waitForURL(
      (u) => u.pathname.startsWith('/player/') && u.searchParams.get('edition') === 'feed-13179',
    );
    await verify('score replay, player search and international profile');
    await visit(cup);
    await ask('How many goals did Grace Nweke score in Q4?');
    await figure(39);
    await click(button(/^Change competition/));
    await click(page.locator('.league .choice').filter({ hasText: 'Commonwealth Games' }));
    await page.waitForURL((u) => u.pathname.includes('/glasgow-2026'));
    await main.getByRole('heading', { level: 1 }).first().waitFor();
    assert.equal(await main.locator('.big-value').count(), 0);
    await ask('Who won gold?');
    await main.locator('.game-answer-title h1').filter({ hasText: 'New Zealand' }).waitFor();
    await verify('Cup fourth-quarter goals and Glasgow coverage');
    await ask('Who was in Uganda’s Glasgow squad?');
    const selection = main.locator('.game-answer .player-item');
    await selection.filter({ hasText: 'Mary Nuba' }).waitFor();
    assert.equal(await selection.count(), 12);
    await click(selection.filter({ hasText: 'Mary Nuba' }));
    await main.getByRole('heading', { name: 'Player stats are unavailable' }).waitFor();
    await main.locator('.also-in a').filter({ hasText: '2025' }).first().waitFor();
    await verify('Glasgow selection, linked profile and missing appearance data');
    if (mobile) await click(button('More'));
    else await click(button('Stats'));
    await click(page.locator(mobile ? '.more-menu' : '.stats-nav').getByRole('link', { name: 'Rankings' }));
    await page.waitForURL((u) => u.pathname.endsWith('/rankings'));
    await visit(ssn);
    await ask('Grace Nweke goals by quarter in SSN 2026');
    const quarters = main.getByRole('group', { name: 'Quarter to inspect' }).getByRole('button');
    await quarters.first().waitFor();
    const figures = [180, 189, 145, 153];
    assert.equal(await quarters.count(), figures.length);
    for (const [index, score] of figures.entries()) {
      const choice = quarters.nth(index);
      await click(choice);
      await figure(score);
      assert.equal(await choice.getAttribute('aria-pressed'), 'true');
      assert.equal(await main.locator('.breakdown tbody tr').count(), 14);
    }
    await ask('Grace Nweke goals 2025 vs 2026');
    await figure(794);
    await figure(667);
    assert.deepEqual(await main.locator('.stat-feature h2').allInnerTexts(), [
      'Grace Nweke · 2025',
      'Grace Nweke · 2026',
    ]);
    await ask('Who took the most intercepts in a single quarter in SSN 2026?');
    await figure(4);
    await main.locator('.stat-feature h1').filter({ hasText: 'Shamera Sterling-Humphrey' }).waitFor();
    await main.locator('.result-context').getByText('Q1', { exact: true }).waitFor();
    await verify('quarter breakdown, season comparison and single-quarter record');
    await ask('Latanya Wilson CentrePass Impact in SSN 2026');
    await main.getByText(/41:05.*None of that time came within five points.*40:53/).waitFor();
    await ask('Jamie-Lee Price CentrePass Impact in SSN 2026');
    await main.getByText(/Jamie-Lee Price played every regulation second in 13 verified/).waitFor();
    await verify('Impact supporting evidence including a full-time player');
    await ask('Alice Teague-Neeld CentrePass Impact in 2026');
    await main.getByRole('heading', { name: 'CentrePass Impact is in testing' }).waitFor();
    await click(main.getByRole('link', { name: 'Alice Teague-Neeld CentrePass Performance in 2026' }));
    const result = main.locator('.rating-results li').first();
    await result.filter({ hasText: '58.40' }).waitFor();
    assert.match(await result.innerText(), /577:06 played · 12 of 13 matches/);
    await click(result.getByRole('link'));
    const playerRating = main.getByRole('region', { name: 'CentrePass Performance' });
    await playerRating.locator('.primary-score').getByText('58.40', { exact: true }).waitFor();
    assert.match(await playerRating.innerText(), /-0\.17/);
    await click(playerRating.locator('summary'));
    await playerRating.locator('details').getByText('58.40', { exact: true }).waitFor();
    await click(playerRating.getByRole('link', { name: 'Rankings' }));
    await page.waitForURL((u) => u.searchParams.get('stat') === 'performance');
    await main
      .locator('.leaders-table tr')
      .filter({ hasText: 'Alice Teague-Neeld' })
      .filter({ hasText: '58.40' })
      .waitFor();
    await verify('same verified time and rating across search, profile and rankings');
    await visit(ssn + '/rankings?metric=centrepass_impact');
    await main.getByRole('heading', { name: 'CentrePass Performance', exact: true }).waitFor();
    assert.match(await main.locator('.leaders-table tbody tr').first().innerText(), /69\.21/);
    await verify('legacy rating links still show Performance');
    await visit('/match/cd-131790104/court');
    await main.getByRole('heading', { name: 'Lineup replay' }).waitFor();
    await visit('/match/cd-132430101');
    const downloadPromise = page.waitForEvent('download');
    await click(main.getByRole('link', { name: 'Add to calendar', exact: true }));
    const file = await downloadPromise;
    const calendar = await readFile(await file.path(), 'utf8');
    assert.match(calendar, /DTSTART:20270410T050000Z/);
    assert.match(calendar, /TRIGGER:-PT30M/);
    await click(button('Remind me'));
    await page.waitForURL((u) => u.pathname === '/auth/signin');
    await verify('navigation, lineup, calendar and signed-out reminder');
    console.log(label + ' question requests: ' + requests.filter((p) => p === '/api/stats/query').length);
  } catch (error) {
    if (errors.length) console.error(label + ' browser errors', errors);
    throw error;
  } finally {
    await context.close();
  }
}
async function main() {
  const browser = await chromium.launch({ channel: process.env.CP_BROWSER_CHANNEL, headless: true });
  try {
    await check(browser, false);
    // Production allows 30 questions per minute per address. A separate
    // browser context shares the address, including reloads and history.
    if (!local) {
      console.log('Allowing the public query limit to reset before the phone checks.');
      await delay(61_000);
    }
    await check(browser, true);
  } finally {
    await browser.close();
  }
}
void main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
