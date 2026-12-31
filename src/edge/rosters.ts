import type { Directory, Player } from '../lib/sport/data';

// Manual crosswalk from published 2026 roster memberships that have no provider
// reference. Each link requires both an unambiguous roster and a matching
// athlete in a public report. No name-only or approximate joins at runtime.
// Sources: data/glasgow-2026/v1, the 2026 league roster and data/results/index.json.
const rosterLinks: [teamSlug: string, rosterName: string, providerId: number][] = [
  // https://kawowo.com/2024/08/10/mary-nuba-she-cranes-shooter-cant-wait-to-play-in-worlds-best-netball-league/
  ['uganda', 'Mary Nuba', 1016559],
  ['jamaica', 'Abigale Sutherland', 1030121],
  ['nsw-swifts', 'Allie Smith', 1014127],
  ['new-zealand', 'Amelia Walmsley', 1023314],
  ['new-zealand', 'Carys Stythe', 1021493],
  ['new-zealand', 'Catherine Hall', 1026828],
  ['jamaica', 'Crystal Plummer', 1030645],
  ['south-africa', 'Elmeré van der Berg', 1025203],
  // https://sunshinecoastlightning.com.au/round-11-injury-update/
  ['scotland', 'Emma Barrie', 1013649],
  ['new-zealand', 'Georgia Heffernan', 1006757],
  ['queensland-firebirds', 'Hulita Veve', 1033807],
  // https://www.citizen.co.za/benoni-city-times/news-headlines/2026/06/27/benonis-golob-looking-forward-to-commonwealth-games-experience/
  ['south-africa', 'Jamie Golob', 1035059],
  // https://westcoastfever.com.au/news/jhaniele-fowler-nembhard-named-finalist-was-highest-sporting-honour
  ['west-coast-fever', 'Jhaniele Fowler', 80826],
  ['south-africa', 'Kamogelo Maseko', 1030817],
  ['south-africa', 'Khanyisa Chawane', 1013703],
  ['new-zealand', 'Kimiora Poi', 1001583],
  ['new-zealand', 'Madeline Gordon', 1006791],
  ['new-zealand', 'Martina Salmon', 1037178],
  ['new-zealand', 'Mila Reuelu-Buchanan', 80640],
  ['melbourne-mavericks', 'Molly Jovic', 1004473],
  ['south-africa', 'Nicola Smith', 1025206],
  ['jamaica', 'Nicole Dixon-Rochester', 999139],
  ['south-africa', 'Owethu Ngubane', 1043975],
  ['south-africa', 'Refiloe Nketsa', 1030831],
  ['south-africa', 'Rolene Streutker', 1030821],
  ['south-africa', 'Sanmarie Visser', 1039161],
  ['jamaica', 'Shanice Beckford', 995108],
  ['nsw-swifts', 'Sophie Fawns', 1025018],
  // https://netball.com.au/news/down-business-steph-fretwell
  ['sunshine-coast-lightning', 'Stephanie Fretwell', 80475],
  ['south-africa', 'Tarle Mathe', 1030019],
  // https://netball.com.au/player/hulita-veve
  ['tonga', 'Hulita Veve', 1033807],
];

export function connectRosters(d: Directory) {
  const editions = new Set(
    d.editions
      .filter(
        (e) =>
          e.season === 2026 &&
          (e.series === 'commonwealth-games-netball' || e.series === 'suncorp-super-netball') &&
          !e.id.startsWith('feed-'),
      )
      .map((e) => e.id),
  );
  if (!editions.size) return;
  const teams = new Map(d.teams.map((t) => [t.slug, t.id]));
  const providers = new Map<number, Player[]>();
  const candidates = new Map<string, Player[]>();
  for (const p of d.players) {
    if (p.providerId) {
      const records = providers.get(p.providerId) ?? [];
      records.push(p);
      providers.set(p.providerId, records);
    }
    if (editions.has(p.edition)) {
      const key = p.team + '/' + p.name;
      const records = candidates.get(key) ?? [];
      records.push(p);
      candidates.set(key, records);
    }
  }
  for (const [slug, name, id] of rosterLinks) {
    const roster = candidates.get(teams.get(slug) + '/' + name);
    const reports = providers.get(id);
    if (!reports?.length || roster?.length !== 1) continue;
    const p = roster[0];
    if (p.providerId || reports.some((r) => r.edition === p.edition)) continue;
    p.providerId = id;
    // Keep original database keys. Only the generated provider links get
    // a canonical database ID, retaining old URLs and old compare selections.
    const names = new Set([p.name, ...reports.map((r) => r.name)]);
    for (const r of [p, ...reports]) {
      r.aliases = [...new Set([...r.aliases, ...names])].filter((a) => a !== r.name);
      if (r.id === 'athlete-' + id) {
        r.legacyIds = [...new Set([...(r.legacyIds ?? []), r.id])];
        r.id = p.id;
      }
    }
  }
}
