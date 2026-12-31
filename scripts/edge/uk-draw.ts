import { clubs, type UKGame } from '../../src/edge/super-league';
import { applyScores, identify, rows, parseScores } from '../../src/edge/uk-source';

const liverpool = 'https://www.mandsbankarena.com/whats-on/netball-super-league-2027/';
const conflicts: Record<string, string> = {
  '2027-04-17 CDR LMA': liverpool,
  '2027-04-17 AOT NFO': liverpool,
  '2027-04-25 CDR LBL': 'https://dragonsnetball.com/fixtures-results/',
  '2027-06-05 BIR AOT':
    'https://www.birminghampanthersnetball.com/events/birmingham-panthers-vs-ao-manchester-thunder',
};

// Use the venue's civil day, never the operator's computer time zone.
// A March fixture can be GMT and an April fixture BST in the same draw.
const london = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
});
function kickoff(day: string, clock: string) {
  const parts = /^(1[0-2]|[1-9])(?:[.:]([0-5]\d))?\s*(am|pm)$/i.exec(clock);
  if (!parts) throw new Error('Invalid NSL clock');
  const hour = (+parts[1] % 12) + (parts[3].toLowerCase() === 'pm' ? 12 : 0);
  const wall = String(hour).padStart(2, '0') + ':' + (parts[2] || '00');
  const utc = Date.parse(day + 'T' + wall + ':00Z');
  const candidates = [utc, utc - 3600000].filter((t) => london.format(t) === wall);
  if (candidates.length !== 1) throw new Error('Invalid or ambiguous NSL local time');
  return new Date(candidates[0]).toISOString();
}

export function validateDraw(games: UKGame[]) {
  const pairs = new Set<string>();
  const slots = new Set<string>();
  for (const g of games) {
    const key = g.home + '-' + g.away;
    if (
      g.home === g.away ||
      pairs.has(key) ||
      !clubs[g.home] ||
      !clubs[g.away] ||
      !Number.isInteger(g.round) ||
      g.round < 1 ||
      g.round > 14 ||
      !g.venue.trim() ||
      g.venue.length > 95 ||
      !g.start.startsWith('2027-') ||
      !Number.isFinite(Date.parse(g.start))
    )
      throw new Error('Invalid NSL game or duplicate pairing ' + key);
    pairs.add(key);
    for (const club of [g.home, g.away]) {
      const slot = g.round + '-' + club;
      if (slots.has(slot)) throw new Error('Club plays twice in a round ' + slot);
      slots.add(slot);
    }
  }
  if (pairs.size !== 56 || slots.size !== 112) throw new Error('Incomplete NSL regular season');
}

export function parseDraw(html: string, previous: UKGame[] = []): UKGame[] {
  const games: UKGame[] = [];
  for (const { round, day, details } of rows(html, 2027)) {
    if (!/\s+vs\s+/i.test(details)) continue;
    const parts = /^(.+?) vs (.+?)(?: - (.+?))?(?: \(| - )(\d+(?:[.:]\d\d)?\s*(?:am|pm))\)?$/i.exec(details);
    if (!parts) throw new Error('Unrecognised NSL fixture in round ' + round);
    const home = identify(parts[1]),
      away = identify(parts[2]);
    let venue = parts[3] ?? '',
      time = parts[4];
    const key = [day, home, away].join(' ');
    // Targeted corrections to the published Sky draw. Do not guess a venue
    // for other missing rows. Home club calendars take priority on conflicts.
    // https://www.thundernetball.co.uk/fixtures/
    if (key === '2027-05-15 AOT LPU' && venue === 'Sir David Wallace Arena') continue;
    // https://www.birminghampanthersnetball.com/events
    if (key === '2027-05-23 BIR LBL' && !venue) venue = 'Utilita Arena Birmingham';
    if (key === '2027-06-05 BIR AOT' && time === '6pm') time = '6.15pm';
    if (key === '2027-04-11 NFO LBL' && venue === 'Motorsport Arena') venue = 'Motorpoint Arena';
    if (venue === 'House Of Sport') venue = 'House of Sport';
    // https://www.livenation.co.uk/event/lexisnexis-dragons-v-london-pulse-cardiff-tickets-edp1711458
    if (key === '2027-06-12 CDR LPU' && venue === 'Utilita Arena') venue = 'Utilita Arena Cardiff';
    if (
      ['2027-04-23 BIR LPU', '2027-06-05 BIR AOT', '2027-06-05 LBL CDR'].includes(key) &&
      venue === 'Utilita Arena'
    )
      venue = 'Utilita Arena Birmingham';
    const checkTime = conflicts[key];
    games.push({ home, away, round, start: kickoff(day, time), venue, ...(checkTime ? { checkTime } : {}) });
  }
  // During the season, some pages replace a scheduled listing with a
  // score. Preserve the checked start and venue only for that exact match.
  if (previous.length && games.length < 56) {
    for (const score of parseScores(html, 2027)) {
      const old = previous.find(
        (g) =>
          g.round === score.round &&
          g.home === score.home &&
          g.away === score.away &&
          g.start.startsWith(score.day + 'T'),
      );
      if (!old) throw new Error('Result has no matching fixture');
      games.push({ ...old });
    }
  }
  validateDraw(games);
  return games.sort((a, b) => a.start.localeCompare(b.start) || a.home.localeCompare(b.home));
}

export function reconcileDraw(
  draw: UKGame[],
  prior: UKGame[],
  scores: ReturnType<typeof parseScores>,
  source: string,
  now = Date.now(),
) {
  validateDraw(draw);
  const games = draw.map((g) => ({ ...g }));
  for (const old of prior) {
    const current = games.find((g) => g.home === old.home && g.away === old.away);
    if (!current || current.round !== old.round) throw new Error('NSL pairing changed round');
    if (old.result) {
      if (old.start !== current.start) throw new Error('Played fixture moved');
      current.result = old.result;
    } else if (current.start !== old.start) {
      throw new Error('Changed NSL start time needs review ' + old.home + '-' + old.away);
    }
  }
  return applyScores(games, scores, source, now);
}
