import { type Directory, type Edition, type WireLine } from './data';
import { sumTimes } from './court';
import { elapsed } from './game';
import {
  performanceBoard,
  performanceScores,
  ratingMinimum,
  ratingNames,
  teamMinimum,
  teamGames,
  type RatingKey,
} from './performance';
import { buildRows } from './metrics';
import type { Help } from './questions';
import { impactEvidence, impactTest } from './impact-evidence';

export function ratingIntent(q: string): RatingKey | undefined {
  if (
    /\b(?:adjusted|adjust|adjusting|adjustment|rapm|apm)\b/.test(q) &&
    /\b(?:plus ?minus|rapm|apm|on court (?:margin|point differential))\b/.test(q)
  )
    return 'adjusted';
  if (/\b(?:attack|attacking|offensive|offen[cs]e) (?:performance|ratings?)\b/.test(q)) return 'attackRating';
  if (/\b(?:defen[cs]e|defensive) (?:performance|ratings?)\b/.test(q)) return 'defenceRating';
  if (
    /\b(?:(?:(?:centre|center) ?pass|cp) (?:performance|ratings?)|performance (?:ratings?|score)|player ratings?)\b/.test(
      q,
    )
  )
    return 'performance';
}
export type RatingPlan = {
  type: 'rating-plan';
  metric: RatingKey;
  edition: Edition;
  people: string[];
  team?: string;
  position?: string;
  scope: string;
  last?: number;
  ascending: boolean;
  limit: number;
};
export type RatingAnswer = {
  type: 'ratings';
  metric: RatingKey;
  editionIds: string[];
  scope: string;
  note: string;
  last?: number;
  team?: string;
  position?: string;
  ascending: boolean;
  selected: boolean;
  eligible: number;
  rows: {
    id: string;
    rank: number;
    score: number;
    seconds: number;
    games: number;
    appearances: number;
    position: string;
  }[];
};

const ideas = [
  'Highest CentrePass Performance in SSN 2026',
  'Best defence rating in SSN 2026',
  'Grace Nweke plus-minus',
];
export function noRating(title: string, message: string, options = ideas): Help {
  return { type: 'help', code: 'coverage', title, message, options };
}

// Do not let a question about a replacement fall through to a player stat or AI hint.
export function impactQuestion(
  q: string,
  original: string,
  d: Directory,
  current: Edition,
): Help | undefined {
  if (
    !/\b(?:impact|wins? (?:added|above replacement)|(?:value|points?|goals?) (?:over|above) replacement|replacement (?:value|rating)|(?:would|could|might) .+ (?:without|replaced|taken off|didn t play|was out|were out|missed the game|was missing))\b/.test(
      q,
    )
  )
    return;
  const renamed = original.replace(/\b(?:cent(?:re|er) ?pass|cp) impact\b/gi, 'CentrePass Performance');
  const example = renamed !== original && !/impact/i.test(renamed) ? renamed : ideas[0];
  const evidence = impactEvidence(d, current, q);
  return noRating(
    'CentrePass Impact is in testing',
    'Insufficient evidence to estimate the change in scoring margin without a player. ' +
      (evidence ?? impactTest) +
      ' The individual rating is now CentrePass Performance.',
    [example, 'How does CentrePass Performance work?', 'Best adjusted plus-minus in SSN 2026'],
  );
}
export function ratingAnswer(d: Directory, plan: RatingPlan, lines: WireLine[]): RatingAnswer | Help {
  const { metric, edition, team, position, ascending, last, people, scope } = plan;
  const roster = d.players.filter((p) => p.edition === edition.id);
  const adjusted = metric === 'adjusted';
  if (adjusted && !roster.some((p) => p.adjusted != null))
    return noRating(
      'No adjusted estimates for this competition',
      'Adjusted plus-minus needs a completed league with enough verified lineups. Try raw plus-minus or CentrePass Performance instead.',
    );
  if (!d.matches.some((m) => m.edition === edition.id && m.caps.PLUS_MINUS === 'AVAILABLE'))
    return noRating(
      'No verified court time',
      'This competition has no verified match intervals for a rating.',
    );
  const board = performanceBoard(roster, buildRows(d, [edition.id], lines, 'player'), last);
  const minimum = adjusted ? teamMinimum : ratingMinimum;
  const ranked = performanceScores(board, metric, team ?? '', position ?? '', minimum, ascending);
  const selected = people.length > 0;
  const missing = people.find((p) => !ranked.some((g) => g.id === p));
  const rule = adjusted
    ? minimum + ' verified minutes across at least ' + teamGames + ' matches'
    : minimum + ' verified minutes';
  if (missing) {
    const who = roster.find((p) => p.id === missing)!;
    const result = board.get(missing);
    if (result?.[metric] != null)
      return noRating(
        'Outside the selected group',
        who.name + ' does not match this team or position filter.',
      );
    const detail = result
      ? who.name +
        ' has ' +
        elapsed(sumTimes(result.seconds)) +
        ' of verified court time (min:sec) in ' +
        result.games +
        (result.games === 1 ? ' match.' : ' matches.')
      : who.name + ' has no verified court time in this selection.';
    return noRating(
      'No published rating for ' + who.name,
      detail + ' ' + ratingNames[metric] + ' needs ' + rule + '.',
      [who.name + ' stats', ...ideas.slice(0, 1)],
    );
  }
  if (!ranked.length) return noRating('No eligible players', 'This selection needs ' + rule + '.');
  const results = selected ? ranked.filter((g) => people.includes(g.id)) : ranked.slice(0, plan.limit);
  return {
    type: 'ratings',
    metric,
    editionIds: [edition.id],
    scope,
    last,
    team,
    position,
    ascending,
    selected,
    eligible: ranked.length,
    note: adjusted
      ? 'Experimental points per 60, adjusted for clubs, teammates and opponents. Minimum ' + rule + '.'
      : '50 is the position benchmark. Short appearances carry less weight. Minimum ' + rule + '.',
    rows: results.map(({ id, rank, result, rating }) => ({
      id,
      rank,
      score: result,
      seconds: sumTimes(rating.seconds),
      games: rating.games,
      appearances: rating.appearances,
      position: rating.position,
    })),
  };
}
