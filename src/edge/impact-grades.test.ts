import { describe, expect, it } from 'vitest';
import { asCsv } from '../../scripts/research/impact/write';
import type { Trial } from '../../scripts/research/impact/trials';
import type { Shift } from '../../scripts/research/sample';
import { discounts, anchoredTerms } from '../../scripts/research/grades/anchor';
import { facts, grade, shortfalls, type Facts } from '../../scripts/research/grades/coverage';
import { consistent } from '../../scripts/research/grades/cases';
import { fit, price, primary, rates, signedLoad } from '../../scripts/research/grades/prices';
import { extended } from '../../scripts/research/grades/support';
import { singleChange } from '../../scripts/research/grades/swaps';

const proof: Facts = {
  regular: true,
  closeSeconds: 900,
  switches: 3,
  complete: true,
  named: 1,
  retained: 0.9,
  seen: 0.5,
  both: true,
  core: true,
  exactStable: true,
  coreStable: true,
};
describe('Comparison coverage is independent of player performance', () => {
  it('uses actual time on the bench within five, lineup history and switch games separately', () => {
    expect(grade(proof)).toBe('A');
    expect(grade({ ...proof, closeSeconds: 899 })).toBe('B');
    expect(grade({ ...proof, switches: 2 })).toBe('B');
    expect(grade({ ...proof, switches: 1 })).toBe('C');
    expect(grade({ ...proof, seen: 0.499 })).toBe('B');
    expect(grade({ ...proof, complete: false, named: 0.99 })).toBe('B');
    expect(grade({ ...proof, regular: false })).toBe('outside');
    expect(shortfalls({ ...proof, closeSeconds: 0, switches: 0 })).toEqual([
      'under_three_switch_games',
      'under_fifteen_close_minutes',
    ]);
  });
  it('keeps unnamed minutes in the denominator even if the trimmed mix is stable', () => {
    const observed = facts({
      observed: 0.32,
      share: 0.8,
      checks: {
        regular: true,
        gap: 0.1,
        closeOff: 3010,
        withAndWithout: 4,
        full: true,
        close: false,
        critical: [],
      },
      simplified: { full: true, close: true, critical: [], retained: 0.7 },
    });
    expect(observed.retained).toBeCloseTo(0.875);
    expect(observed.seen).toBeCloseTo(0.4);
    expect(grade(observed)).toBe('C');
    expect(grade(observed, { minimum: 0.8 })).toBe('B');
    expect(grade(observed, { trim: false })).toBe('D');
    expect(grade({ ...observed, coreStable: false }, { minimum: 0.8 })).toBe('C');
  });
  it('keeps a useful part separate from full identification', () => {
    const partial = { ...proof, exactStable: false, coreStable: false, both: false, core: false };
    expect(extended(partial, 0)).toBe('D');
    expect(extended(partial, 0.899)).toBe('C');
    expect(extended(partial, 0.9)).toBe('B');
    expect(extended(partial, 1)).toBe('B');
    expect(extended({ ...partial, switches: 1 }, 0.99)).toBe('C');
    expect(extended({ ...partial, regular: false }, 1)).toBe('outside');
  });
  it('requires all bounds strictly on the same side as the estimate', () => {
    expect(consistent(1, [0, 2])).toBe(false);
    expect(consistent(-1, [-2, -0.01])).toBe(true);
    expect(consistent(-1, [0.01, 2])).toBe(false);
    expect(consistent(0, [0, 0])).toBe(false);
    expect(consistent(1, null)).toBe(false);
  });
});
describe('Recalibrating minutes without looking ahead', () => {
  it('solves both an interior and a correlated boundary solution', () => {
    expect(
      rates(
        [
          { x: 1, z: 0, y: 2 },
          { x: 0, z: 1, y: 4 },
        ],
        1,
      ),
    ).toEqual({ seen: 1, projected: 2 });
    // Clipping the negative coefficient of the unconstrained solution would incorrectly give 2.
    expect(
      rates(
        [
          { x: 1, z: 0, y: 2 },
          { x: 1, z: 1, y: 1 },
        ],
        0,
      ),
    ).toEqual({ seen: 1.5, projected: 0 });
    expect(rates([{ x: 0, z: 0, y: 1 }], 1)).toEqual({ seen: 0, projected: 0 });
    expect(rates([{ x: 1, z: 1, y: 1 }], 0)).toEqual({ seen: 1, projected: 0 });
    expect(() => rates([], 1)).toThrow();
    expect(() => rates([{ x: 1, z: Number.NaN, y: 5 }], 1)).toThrow();
  });
  it('respects the old single price and never removes scoreboard evidence', () => {
    expect(price({ seen: 0.5, projected: 0.5 }, -2, 3, 10)).toBe(3);
    expect(price({ seen: 0.5, projected: 0 }, -2, 0, 10)).toBe(-2);
    const a = anchoredTerms(0.25, 2, 8, 0, 6, 0);
    expect(a.start).toBe(4);
    expect(a.start + a.x + a.z).toBe(3.5);
  });
  it('holds projected discounts below known-lineup discounts', () => {
    const pair = (x: number, z: number) =>
      discounts([
        { x: 1, z: 0, y: x },
        { x: 0, z: 1, y: z },
      ]);
    expect(pair(0.8, 0.2)).toEqual({ seen: 0.8, projected: 0.2 });
    expect(pair(0, 1)).toEqual({ seen: 0.5, projected: 0.5 });
    expect(pair(2, 0.25)).toEqual({ seen: 1, projected: 0.25 });
    expect(pair(-2, -1)).toEqual({ seen: 0, projected: 0 });
  });
  it('trains only on development blocks and counts simultaneous absences separately', () => {
    const row = {
      stage: 'development',
      year: 2021,
      round: 8,
      base: 0,
      actual: 2,
      people: [{ id: 1, club: 1 }],
      values: { observed: { signal: 1 }, revised: { signal: 1, offset: 0 } },
    } as Trial;
    const test: Trial = { ...row, stage: 'recent', year: 2025, actual: -100 };
    expect(fit([row, test])).toEqual(fit([row]));
    expect(() => fit([{ ...row, year: 2023 }])).toThrow();
    expect(() => fit([{ ...row, round: 4 }])).toThrow();
    expect(primary(test)).toBe(true);
    expect(primary({ ...test, people: [...test.people, { id: 2, club: 3 }] })).toBe(false);
    expect(primary({ ...test, stage: 'recovered' })).toBe(false);
  });
  it('counts unassigned load exactly once, from the correct perspective', () => {
    const row: Parameters<typeof signedLoad>[0] = {
      home: 1,
      required: 1.25,
      plans: [
        {
          club: 1,
          weights: [
            [10, 0.5],
            [11, -0.5],
          ],
          unknown: [0.25],
          earlier: [],
        },
        {
          club: 2,
          weights: [
            [21, 0.5],
            [22, -0.5],
          ],
          unknown: [0],
          earlier: [],
        },
      ],
    };
    expect(signedLoad(row)).toBe(-0.25);
    expect(signedLoad({ ...row, home: 2 })).toBe(0.25);
  });
});
describe('A single mid-quarter switch', () => {
  const a = {
    period: 2,
    home: [1, 2, 3, 4, 5, 6, 7],
    away: [11, 12, 13, 14, 15, 16, 17],
    start: 200,
    seconds: 240,
  } as Shift;
  const b = { ...a, home: [8, 2, 3, 4, 5, 6, 7], start: 440, lead: -5 };
  it('holds all 13 other positions and the scoring window fixed', () => {
    expect(singleChange(a, b)).toMatchObject({ from: 1, to: 8, side: 'home', close: true, window: true });
    expect(singleChange(a, { ...b, lead: 6 })?.close).toBe(false);
    expect(singleChange(a, { ...b, start: 599 })?.window).toBe(false);
    expect(singleChange(a, { ...b, seconds: 119 })?.window).toBe(false);
    expect(singleChange(a, { ...b, period: 3 })).toBeNull();
    expect(singleChange(a, { ...b, away: [18, ...a.away.slice(1)] })).toBeNull();
  });
  it('leaves unavailable scores blank and blocks spreadsheet formulas in display names', () => {
    expect(asCsv([{ name: '=2+2', points: null }])).toBe('name,points\n"\'=2+2",\n');
    expect(asCsv([{ name: 'A "B"', points: -2 }])).toBe('name,points\n"A ""B""",-2\n');
  });
});
