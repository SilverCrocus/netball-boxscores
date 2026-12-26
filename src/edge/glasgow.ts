import { declarations } from '../../data/glasgow-2026/v1/source-manifest.json';
import type { Directory, Player } from '../lib/sport/data';
import { words } from '../lib/sport/language';

// The original import needed a primary bib on every entry. The selection lists
// are independently referenced facts. Keep them separate from court time,
// box scores, captaincies, images and bibs. Leave v1 and the database intact.
const missing = ['MWI', 'TON', 'TTO', 'UGA'] as const;

function selected(edition: string, team: string, code: string, name: string): Player {
  return {
    id: 'glasgow-26-' + code.toLowerCase() + '-' + words(name).replace(/[^a-z0-9]+/g, '-'),
    edition,
    team,
    name,
    aliases: [],
    position: '',
  };
}

export function glasgowSquads(d: Directory) {
  const e = d.editions.find(
    (e) => e.series === 'commonwealth-games-netball' && e.slug === 'glasgow-2026' && e.season === 2026,
  );
  if (!e || !d.matches.some((m) => m.edition === e.id && m.caps.FINAL_SCORE === 'AVAILABLE')) return;
  const entries = new Set(d.entries.filter((x) => x.edition === e.id).map((x) => x.team));
  const team = (code: string) => d.teams.find((t) => t.abbreviation === code && entries.has(t.id));
  const squad = (id: string) => d.players.filter((p) => p.edition === e.id && p.team === id);
  for (const code of missing) {
    const side = team(code);
    if (!side || squad(side.id).length) continue;
    const { members, status } = declarations.squadMembers[code];
    if (status !== 'FINAL' || declarations.squadCoverage[code].identity !== 'VERIFIED' || members.length !== 12)
      continue;
    const rows = members.map((name) => selected(e.id, side.id, code, name));
    if (new Set(rows.map((p) => p.id)).size !== 12) continue;
    d.players.push(...rows);
  }
  // Team England confirmed this change ahead of their opening match.
  // https://teamengland.org/news/clark-ready-to-seize-her-commonwealth-chance
  // Keep the withdrawn athlete's original link and any saved profile intact.
  const england = team('ENG');
  if (england) {
    const current = squad(england.id);
    const original = current.find((p) => p.name === 'Natalie Metcalf');
    if (original && current.length === 12 && !current.some((p) => p.name === 'Ella Clark')) {
      original.withdrawn = true;
      d.players.push(selected(e.id, england.id, 'ENG', 'Ella Clark'));
    }
  }
}
