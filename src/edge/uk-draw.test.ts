// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseScores } from './uk-source';
import { parseDraw, reconcileDraw, validateDraw } from '../../scripts/edge/uk-draw';
import snapshot from '../../data/results/nsl-2027.json';
import { clubs, drawSource, type UKGame } from './super-league';

const draw = snapshot as UKGame[];
const now = Date.UTC(2027, 2, 6);
const result = { round: 1, day: '2027-03-05', home: 'AOT', away: 'LBL', hs: 60, aws: 52 } as const;
const round = (row: string) => '<h3>Round One</h3><ul><li>Friday, March 5: ' + row + '</li></ul>';

function listing() {
  const date = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'Europe/London',
  });
  const clock = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Europe/London',
  });
  let last = 0,
    html = '';
  for (const g of draw) {
    if (last !== g.round) html += '<h3>Round ' + g.round + '</h3>';
    last = g.round;
    const start = new Date(g.start);
    const time = clock.format(start).toLowerCase().replace(/\s/g, '').replace(':00', '').replace(':', '.');
    html +=
      '<ul><li>' +
      date.format(start) +
      ': ' +
      clubs[g.home][0] +
      ' vs ' +
      clubs[g.away][0] +
      ' - ' +
      g.venue +
      ' (' +
      time +
      ')</li></ul>';
  }
  return html;
}

describe('Public UK fixture and score import', () => {
  it('round-trips London civil times, ignoring one known duplicate while retaining the real venue', () => {
    const html = listing()
      .replace(
        'AO Thunder vs London Pulse - National Cycling Centre (5pm)',
        'AO Thunder vs London Pulse - Sir David Wallace Arena (5pm)</li><li>Saturday, May 15: AO Thunder vs London Pulse - National Cycling Centre (5pm)',
      )
      .replace(
        'London Pulse vs AO Thunder - Copper Box Arena (6pm)',
        'London Pulse vs AO Thunder - Copper Box Arena - 6pm',
      )
      .replace(
        'Birmingham Panthers vs Loughborough Lightning - Utilita Arena Birmingham (6pm)',
        'Birmingham Panthers vs Loughborough Lightning (6pm)',
      );
    expect(parseDraw(html)).toEqual(draw);
  });
  it('fails closed on missing matches, duplicates, unexpected dates and unknown teams', () => {
    const html = listing();
    expect(() => parseDraw('Rate limited')).toThrow('Incomplete');
    expect(() => validateDraw([...draw, draw[0]])).toThrow();
    expect(() => parseDraw(html.replace('Friday, March 5', 'Monday, March 5'))).toThrow('weekday');
    expect(() => parseDraw(html.replace('AO Thunder', 'Mystery Team'))).toThrow('club');
    expect(() => parseDraw(html.replace('7pm', 'TBC'))).toThrow();
    expect(() =>
      reconcileDraw([{ ...draw[0], start: '2027-03-05T20:30:00Z' }, ...draw.slice(1)], draw, [], drawSource),
    ).toThrow('review');
  });
  it('keeps a match URL stable when the source replaces a scheduled fixture with a result', () => {
    const html = listing().replace(
      'AO Thunder vs Loughborough Lightning - Belle Vue Arena (7pm)',
      'AO Thunder 60-52 Loughborough Lightning',
    );
    const scores = parseScores(html, 2027);
    expect(scores).toEqual([result]);
    const updated = reconcileDraw(parseDraw(html, draw), draw, scores, drawSource, now);
    expect(updated[0]).toEqual({ ...draw[0], result: { home: 60, away: 52, source: drawSource } });
    expect(reconcileDraw(draw, updated, [], drawSource, now)[0]).toEqual(updated[0]);
    expect(() => reconcileDraw(draw, updated, [{ ...result, aws: 55 }], drawSource, now)).toThrow(
      'conflicting',
    );
  });
  it('keeps finals out and adds an explicitly identified extra-time period exactly once', () => {
    const historical =
      '<h3>Grand Final</h3><ul><li>Saturday June 20: London Pulse 54-51 Manchester Thunder</li></ul>' +
      '<h4>Round 13</h4><ul><li>Sunday May 24: London Pulse 56-56 (11-10 OT) LexisNexis Dragons</li></ul>';
    expect(parseScores(historical, 2026)).toEqual([
      { round: 13, day: '2026-05-24', home: 'LPU', away: 'CDR', hs: 67, aws: 66 },
    ]);
  });
  it('rejects unresolved, duplicate, future or mismatched results', () => {
    expect(parseScores(round('AO Thunder vs Loughborough Lightning - Belle Vue Arena (7pm)'), 2027)).toEqual(
      [],
    );
    expect(() => parseScores(round('AO Thunder 0-0 Loughborough Lightning'), 2027)).toThrow('Unresolved');
    expect(() => reconcileDraw(draw, draw, [result], drawSource, 0)).toThrow();
    expect(() => reconcileDraw(draw, draw, [result, result], drawSource, now)).toThrow();
    expect(() =>
      reconcileDraw(draw, draw, [{ ...result, home: 'LBL', away: 'AOT' }], drawSource, now),
    ).toThrow();
  });
});
