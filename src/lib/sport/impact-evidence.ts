import clocks from '../../../data/results/impact-clocks.json';
import type { Directory, Edition } from './data';
import { chooseEdition, matchPlayers, matchTeams } from './language';

const clock = (value: number) => Math.floor(value / 60) + ':' + String(value % 60).padStart(2, '0');

export const impactTest =
  'Across 51 Super Netball games with one missing regular, the average margin error was 8.59 points with Impact and 8.42 with clubs alone.';

export function impactEvidence(d: Directory, current: Edition, q: string) {
  // Only answer a single, unambiguous, regular-season player question. Other
  // competitions, time windows and missing reports get the general explanation.
  if (
    /\b(career|finals?|playoffs?|rounds?|quarters?|today|yesterday|matches?|last \d+|first \d+|against|versus|vs|anz|world cup|tests?|internationals?|world series|netball super league|nsl|fast ?5|squad|compare|comparison|jamaica|diamonds|silver ferns|roses)\b/.test(
      q,
    )
  )
    return;
  const teams = matchTeams(d, q, current);
  if (teams.length > 1) return;
  const { options, unavailable, all } = chooseEdition(d, current, q, teams);
  if (all || unavailable.length || options.length !== 1) return;
  const e = options[0];
  if (e.series !== 'suncorp-super-netball' || (e.season !== 2025 && e.season !== 2026)) return;
  const found = matchPlayers(
    d.players.filter((p) => p.edition === e.id),
    q,
  );
  if (found.length !== 1 || found[0].word.length < 4) return;
  const p = found[0].item;
  if (p.providerId == null || p.withdrawn || teams.some((t) => t.item.id !== p.team)) return;
  const season = clocks[e.season];
  const player = season.players[String(p.providerId) as keyof typeof season.players];
  if (!player || !d.teams.some((t) => t.id === p.team && t.providerId === player.club)) return;
  // A per-match override or season withdrawal must invalidate the snapshot.
  const accepted = new Map(
    d.matches
      .filter(
        (m) =>
          m.edition === e.id &&
          m.status === 'COMPLETED' &&
          m.verified &&
          m.game &&
          m.caps.PLUS_MINUS === 'AVAILABLE' &&
          m.caps.SCORE_FLOW === 'AVAILABLE' &&
          !m.final,
      )
      .map((m) => [m.game, m]),
  );
  if (accepted.size !== season.matches.length || !season.matches.every((id) => accepted.has(id))) return;
  const games = [...accepted.values()].filter((m) => m.home === p.team || m.away === p.team).length;
  if (!games) return;
  const window = games + ' verified SSN ' + e.season + ' regular-season games';
  if (!player.off)
    return (
      p.name +
      ' played every regulation second in ' +
      window +
      '. There is no time off court to compare with her teammates covering those minutes.'
    );
  const off = 'Across ' + window + ', ' + p.name + ' was off court for ' + clock(player.off) + ' (min:sec). ';
  const large = Math.max(player.wellAhead, player.farBehind);
  const context =
    large >= 0.5 * player.off
      ? ' Her team ' +
        (player.wellAhead >= player.farBehind ? 'led' : 'trailed') +
        ' by 16 or more for ' +
        clock(large) +
        ' of that time.'
      : '';
  if (!player.close) return off + 'None of that time came within five points.' + context;
  const change =
    player.changes === 0 ? 'no games' : player.changes === 1 ? 'one game' : player.changes + ' games';
  const detail =
    clock(player.close) +
    ' came within five points. She was both on and off court at that margin in ' +
    change +
    '.';
  return off + detail + (player.changes > 1 ? ' ' + impactTest : '');
}
