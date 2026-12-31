// Exercise account actions only on the loopback development Worker. See docs.
import { randomBytes } from 'node:crypto';
import { strict as assert } from 'node:assert';
import { chromium } from 'playwright';
import type { Account, Directory } from '../../src/lib/sport/data';
import { matchUrl, teamUrl } from '../../src/lib/sport/routes';

const origin = 'http://127.0.0.1:4174';
async function main() {
  const browser = await chromium.launch(process.env.PW_CHROMIUM ? {} : { channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(9500);
  try {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.name));
    page.on('response', (res) => {
      if (res.status() >= 400 && res.url().startsWith(origin + '/api/'))
        console.warn(res.status(), new URL(res.url()).pathname);
    });
    const response = await page.request.get(origin + '/api/directory', { maxRedirects: 0 });
    assert(response.ok(), 'Start the local Worker with the development database');
    const d = (await response.json()) as Directory;
    const e = d.editions.find((x) => x.series === 'suncorp-super-netball' && x.season === 2026)!;
    const team = d.teams.find((t) => t.slug === 'west-coast-fever')!;
    const match = d.matches.find((g) => g.edition === e.id && g.final === 'GRAND')!;
    const next = d.matches.find(
      (m) => m.id.startsWith('cd-') && m.status === 'SCHEDULED' && Date.parse(m.start) > Date.now(),
    );
    const session = async () =>
      ((await (await page.request.get(origin + '/api/auth/session')).json()) as { user: Account | null }).user;
    const email = 'scores-' + randomBytes(9).toString('hex') + '@example.invalid';
    const password = randomBytes(24).toString('base64url');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const waitForSession = async () => {
      await page.locator("a.account-link[href='/settings']").waitFor({ timeout: 10000 });
    };
    await page.goto(origin + teamUrl(team, e));
    await button('Follow').click();
    await page.locator('.auth-switch a').click();
    await page.locator('input[name=name]').fill('Test fan');
    await page.locator('input[name=email]').fill(email);
    await page.locator('input[name=password]').fill(password);
    await page.locator('button[type=submit]').click();
    await waitForSession();
    assert.equal(new URL(page.url()).pathname, '/team/' + team.slug);
    const saved = await page.context().cookies();
    assert(saved.some((c) => c.name === 'cp_local_session' && c.httpOnly && c.sameSite === 'Lax'));
    await button('Follow').click();
    await button('Following').waitFor();
    assert((await session())?.teams.includes(team.id));
    await page.goto(origin + matchUrl(match));
    await waitForSession();
    await button('Save').click();
    await button('Saved').waitFor();
    assert((await session())?.favorites.includes(match.id));
    if (next) {
      await page.goto(origin + matchUrl(next));
      await waitForSession();
      await button('Remind me').click();
      await button('Reminder set').waitFor();
      assert((await session())?.reminders.includes(next.id));
      await button('Reminder set').click();
      await button('Remind me').waitFor();
      assert(!(await session())?.reminders.includes(next.id));
    }
    const blocked = await page.request.post(origin + '/api/user/favorites', {
      data: { matchId: match.id },
      headers: { Origin: 'https://example.invalid' },
    });
    assert.equal(blocked.status(), 403);
    await page.goto(origin + '/settings');
    await button('Sign out').click();
    await page.waitForURL(origin + '/');
    assert.equal(await session(), null);
    await page.goto(origin + '/auth/signin?next=' + encodeURIComponent('//example.invalid/'));
    await page.locator('input[name=email]').fill(email);
    await page.locator('input[name=password]').fill(password);
    await page.locator('button[type=submit]').click();
    await waitForSession();
    assert.equal(page.url(), origin + '/settings');
    await button('Following').click();
    await button('Following').waitFor({ state: 'detached' });
    await button('Saved').click();
    await page.locator('.saved-match').waitFor({ state: 'detached' });
    const user = await session();
    assert(user && !user.teams.length && !user.favorites.length && !user.reminders.length);
    await button('Sign out').click();
    await page.waitForURL(origin + '/');
    const rejected = await page.request.get(origin + '/api/user/favorites');
    assert.equal(rejected.status(), 401);
    assert.deepEqual(errors, []);
    console.log(
      'Local account checks passed. Sign-up, sign-in, return paths, preferences, origin, sign-out and cookie expiry verified.',
    );
  } finally {
    await browser.close();
  }
}
main().catch((err) => {
  console.error(String(err).split('\n').slice(0, 4).join('\n'));
  process.exitCode = 1;
});
