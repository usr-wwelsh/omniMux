import type { Song } from './subsonic';

export type Counts = Record<string, number>;

export interface Ranked {
  name: string;
  detail: string;
  plays: number;
  coverArt?: string;
}

export interface Stats {
  plays: number;
  minutes: number;
  added: number;
  firstAdded?: string;
  topSongs: Ranked[];
  topArtists: Ranked[];
  topAlbums: Ranked[];
}

export type Art =
  | 'cube' | 'rings' | 'bars' | 'starburst' | 'vinyl' | 'blobs'
  | 'torus' | 'zigzag' | 'floor' | 'confetti' | 'orbit';

export interface Card {
  id: string;
  art: Art;
  kicker: string;
  headline: string;
  lines: string[];
  coverArt?: string;
  hue: number;
}

export function bannerOpen(now: Date): boolean {
  return now.getMonth() === 0 && now.getDate() <= 14;
}

export function yearCounts(current: Counts, previous: Counts): Counts {
  const out: Counts = {};
  for (const [id, plays] of Object.entries(current)) {
    const delta = plays - (previous[id] ?? 0);
    if (delta > 0) out[id] = delta;
  }
  return out;
}

function top(songs: Song[], counts: Counts, key: (s: Song) => string, describe: (s: Song) => Omit<Ranked, 'plays'>): Ranked[] {
  const groups = new Map<string, Ranked>();
  for (const s of songs) {
    const plays = counts[s.id];
    if (!plays) continue;
    const found = groups.get(key(s));
    if (found) found.plays += plays;
    else groups.set(key(s), { ...describe(s), plays });
  }
  return [...groups.values()].sort((a, b) => b.plays - a.plays || a.name.localeCompare(b.name)).slice(0, 5);
}

export function computeStats(songs: Song[], counts: Counts, year: number): Stats {
  let plays = 0;
  let seconds = 0;
  for (const s of songs) {
    plays += counts[s.id] ?? 0;
    seconds += (counts[s.id] ?? 0) * s.duration;
  }
  const added = songs.flatMap((s) => (s.created?.startsWith(`${year}-`) ? [s.created] : [])).sort();
  return {
    plays,
    minutes: Math.round(seconds / 60),
    added: added.length,
    firstAdded: added[0],
    topSongs: top(songs, counts, (s) => s.id, (s) => ({ name: s.title, detail: s.artist, coverArt: s.coverArt })),
    topArtists: top(songs, counts, (s) => s.artist, (s) => ({ name: s.artist, detail: '', coverArt: s.coverArt })),
    topAlbums: top(songs, counts, (s) => s.albumId, (s) => ({ name: s.album, detail: s.artist, coverArt: s.coverArt })),
  };
}

function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function previewSeed(username: string, year: number): number {
  let h = 2166136261;
  for (const ch of `${username}:${year}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

type Roll = (min: number, max: number) => number;
type Pick = (options: string[]) => string;

export interface Fake {
  kicker: string;
  headline: string;
  line: string;
}

const NONSENSE = ['Grembles', 'Flonks', 'Wimbles', 'Snorbs', 'Dreebs', 'Clompets', 'Vonks', 'Sprungles'];

const NAMES = ['Gary', 'Denise', 'Big Trevor', 'The Other Gary', 'Pam', 'Uncle Rhombus'];

const FAKES: ((roll: Roll, pick: Pick) => Fake)[] = [
  (roll) => ({ kicker: 'You barely zorped', headline: `${roll(2, 4)} zorps`, line: 'We are not mad.' }),
  (_, pick) => ({ kicker: 'Top Wimblor', headline: pick(NAMES), line: 'For the third year running.' }),
  (roll) => ({ kicker: 'Dribs per capita', headline: `0.${roll(1, 9)}`, line: `Your region averages ${roll(700, 990)}.` }),
  (_, pick) => ({ kicker: 'Clompage', headline: pick(['Severe', 'Moist', 'Total', 'Early Onset']), line: 'No further information is available.' }),
  (roll) => ({ kicker: 'Times you got plonked', headline: String(roll(212, 960)), line: 'Most of them on a Tuesday.' }),
  (_, pick) => ({ kicker: 'Your Shlorp style', headline: pick(['Sideways', 'Upward', 'Reluctant', 'Municipal']), line: `Only ${pick(NAMES)} shlorps like this.` }),
  (roll) => ({ kicker: 'Unclaimed gloops', headline: roll(1000, 9999).toLocaleString('en-US'), line: 'These expire at midnight.' }),
  (roll) => ({ kicker: 'Frimp to glant ratio', headline: `${roll(8, 40)}:1`, line: 'Please speak to someone.' }),
  (_, pick) => ({ kicker: 'You were outblenked by', headline: pick(NAMES), line: 'By a lot. It was hard to watch.' }),
  (roll) => ({ kicker: 'Minutes spent wuzzling', headline: String(roll(3, 9)), line: 'Down from 40,000. What happened?' }),
  (_, pick) => ({ kicker: 'Your Plimsy is now', headline: pick(['Legal', 'Damp', 'Public', 'Load-bearing']), line: 'This cannot be undone.' }),
  (roll) => ({ kicker: 'Jibbs sent to council', headline: String(roll(11, 77)), line: 'They have written back.' }),
];

const MIDDLE_FAKES = 3;

export function fakeStats(seed: number): Fake[] {
  const next = random(seed);
  const roll: Roll = (min, max) => min + Math.floor(next() * (max - min + 1));
  const pick: Pick = (options) => options[roll(0, options.length - 1)];
  const word = pick(NONSENSE);
  const before = roll(30, 90);
  const after = roll(2, 14);
  const pool = [...FAKES];
  const middle = Array.from({ length: MIDDLE_FAKES }, () => pool.splice(roll(0, pool.length - 1), 1)[0](roll, pick));
  return [
    { kicker: `Your ${word}`, headline: 'Shrank', line: `From ${before} down to ${after}. We're so sorry.` },
    ...middle,
    {
      kicker: `Update: your ${word}`,
      headline: pick(['It got worse', 'Gone', `${pick(NAMES)} has them`]),
      line: pick(['We did everything we could.', 'Please stop asking.', 'The family has requested privacy.']),
    },
  ];
}

const HUES = [78, 330, 225, 22, 270, 165, 52, 355, 195, 300, 135];
const FAKE_ART: Art[] = ['torus', 'zigzag', 'floor', 'confetti', 'blobs'];

const ranked = (items: Ranked[]) => items.map((r, i) => `${i + 1}. ${r.name}`);

export function buildCards(stats: Stats, year: number, seed: number): Card[] {
  const [song] = stats.topSongs;
  const [artist] = stats.topArtists;
  const [album] = stats.topAlbums;
  const real: Omit<Card, 'hue'>[] = [
    { id: 'intro', art: 'cube', kicker: 'omniMux Wrapped', headline: String(year), lines: ['Your year, mostly accurate.'] },
    { id: 'minutes', art: 'rings', kicker: 'Minutes listened', headline: stats.minutes.toLocaleString('en-US'), lines: [`${stats.plays.toLocaleString('en-US')} plays`] },
    { id: 'top-songs', art: 'bars', kicker: 'Top songs', headline: song?.name ?? 'Silence', lines: ranked(stats.topSongs), coverArt: song?.coverArt },
    { id: 'top-artists', art: 'starburst', kicker: 'Top artists', headline: artist?.name ?? 'Nobody', lines: ranked(stats.topArtists), coverArt: artist?.coverArt },
    { id: 'top-albums', art: 'vinyl', kicker: 'Top albums', headline: album?.name ?? 'None', lines: ranked(stats.topAlbums), coverArt: album?.coverArt },
    { id: 'added', art: 'orbit', kicker: 'Songs added', headline: stats.added.toLocaleString('en-US'), lines: [stats.firstAdded ? `First one on ${stats.firstAdded.slice(0, 10)}` : 'A quiet year for the collection.'] },
  ];
  const fake = fakeStats(seed).map((f, i) => ({ id: `fake-${i + 1}`, art: FAKE_ART[i], kicker: f.kicker, headline: f.headline, lines: [f.line] }));
  const [intro, ...rest] = real;
  const mixed = [intro, rest[0], fake[0], rest[1], fake[1], rest[2], fake[2], rest[3], fake[3], rest[4], fake[4]];
  return mixed.map((card, i) => ({ ...card, hue: (HUES[i % HUES.length] + seed) % 360 }));
}
