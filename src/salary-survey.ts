// The salary survey: signed-up pilots rate each other from 0 to 10, and the league's operators turn the
// ratings into salaries whenever they choose. A salary is 70% the survey and 30% the ladder:
//
//   survey  each pilot's ratings with the top and bottom 15% dropped and the rest averaged. A pilot's rating
//           of themselves is never asked for, and "don't know" is not a rating.
//   ladder  the pilot's rating on the Reloaded 4v4 ladder, scaled across the signed-up pilots who are on it:
//           the highest of them scores 10, the lowest 0, the rest in a straight line between.
//
// A pilot with no ladder rating is paid on the survey alone. Salaries are rounded to the nearest half.

export const surveyWeight = 0.7;
export const trimShare = 0.15;
// A rating is 0 to 10 in steps of a half; the salary a season sets may be finer, in quarters
export const ratingSteps = Array.from({ length: 21 }, (_, i) => i / 2);

// How to rate: shown beside the survey, and the same bands as the league's salary rules
export const rubric: { low: number; high: number; label: string; text: string }[] = [
  { low: 0, high: 3, label: 'Beginner', text: 'New to the game or to 4v4, still learning the basics.' },
  { low: 3, high: 5, label: 'Rotational or developing', text: 'Useful in the right lineup, or improving quickly.' },
  { low: 5, high: 7, label: 'League average', text: 'Can be a solid contributor, but comes with a few flaws.' },
  { low: 7, high: 9, label: 'Strong starter', text: 'Plays every match for a contender. Reliable in any lineup.' },
  { low: 9, high: 10, label: 'Franchise player', text: 'Among the best in the league. Carries a squad and wins fights other pilots lose.' },
];

// Pilots rate while salaries are provisional: only in a season whose pilots have salaries, until operators
// lock them in, and never once the draft starts
export const surveyOpen = (s: { closed?: boolean; champion: string | null; draft: unknown; draftFinished?: boolean; matches: unknown[]; salariesFinal?: boolean; formation?: { salaries?: boolean } }) =>
  s.formation?.salaries !== false && !s.salariesFinal && !s.closed && !s.champion && !s.draft && !s.draftFinished && !s.matches.length;

// A season's salary: 0 or more in steps of a quarter, such as 7.25. The survey itself rates in halves.
export const validSalary = (n: number) => Number.isFinite(n) && n >= 0 && Number.isInteger(n * 4);
export const roundHalf = (n: number) => Math.round(n * 2) / 2;

// The rating a form field holds: a number on the scale, "unsure" for don't know, or nothing
export function parseRating(value: string | undefined): number | null | undefined {
  const text = String(value ?? '').trim();
  if (!text) return undefined;
  if (text === 'unsure') return null;
  const n = Number(text);
  return ratingSteps.includes(n) ? n : NaN;
}

// The ratings left once the top and bottom 15% are dropped, averaged. Below seven ratings none are dropped.
export function trimmedMean(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const drop = Math.floor(sorted.length * trimShare);
  const kept = sorted.slice(drop, sorted.length - drop);
  return { mean: kept.reduce((sum, n) => sum + n, 0) / kept.length, dropped: drop * 2 };
}

// Ladder ratings onto 0–10, across the pilots who have one
export function ladderScores(ratings: Map<number, number>) {
  const values = [...ratings.values()];
  const low = Math.min(...values),
    high = Math.max(...values);
  return new Map([...ratings].map(([id, r]) => [id, high > low ? (10 * (r - low)) / (high - low) : 5]));
}

export type Rating = { rater: number; pilot: number; rating: number | null };
export type SalaryRow = {
  id: number;
  name: string;
  ratings: number;
  unsure: number;
  dropped: number;
  survey: number | null;
  ladder: number | null;
  ladderScore: number | null;
  salary: number | null;
};

// Every signed-up pilot's salary as the survey and ladder stand. Only ratings between pilots who are both
// signed up count, so a pilot who withdraws takes their ratings with them.
export function salaries(players: Record<number, string>, ratings: Rating[], ladder: Map<string, number>, exclude: number[] = []): SalaryRow[] {
  const ids = Object.keys(players).map(Number);
  const onLadder = new Map(ids.flatMap((id) => (ladder.has(players[id].toLowerCase()) ? [[id, ladder.get(players[id].toLowerCase())!]] : [])));
  const scaled = ladderScores(onLadder);
  return ids
    .map((id) => {
      const mine = ratings.filter((r) => r.pilot === id && r.rater !== id && Object.hasOwn(players, r.rater) && !exclude.includes(r.rater));
      const given = mine.flatMap((r) => (r.rating === null ? [] : [r.rating]));
      const trimmed = trimmedMean(given);
      const ladderScore = scaled.get(id) ?? null;
      const survey = trimmed?.mean ?? null;
      const blended = survey === null ? null : ladderScore === null ? survey : surveyWeight * survey + (1 - surveyWeight) * ladderScore;
      return {
        id,
        name: players[id],
        ratings: given.length,
        unsure: mine.length - given.length,
        dropped: trimmed?.dropped ?? 0,
        survey,
        ladder: onLadder.get(id) ?? null,
        ladderScore,
        salary: blended === null ? null : roundHalf(blended),
      };
    })
    .sort((a, b) => (b.salary ?? -1) - (a.salary ?? -1) || a.name.localeCompare(b.name));
}

// Every answer, one row each, with what the rater's head-to-heads suggested, for an operator to work with elsewhere
export function ratingsCsv(players: Record<number, string>, ratings: (Rating & { updatedAt: string })[], suggested = new Map<number, Map<number, number>>()) {
  const cell = (v: string | number) => (/[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v));
  const name = (id: number) => players[id] ?? 'Withdrawn pilot ' + id;
  const rows = ratings.map((r) =>
    [r.rater, name(r.rater), r.pilot, name(r.pilot), suggested.get(r.rater)?.get(r.pilot) ?? '', r.rating ?? 'not sure', r.updatedAt].map(cell).join(','),
  );
  return ['rater_id,rater,pilot_id,pilot,suggested,rating,updated_at', ...rows].join('\n') + '\n';
}

// Head-to-heads. A pilot is shown two others at a time and picks the one they would rather have on their
// squad, or says they can't say. Their picks are fitted into a strength for each pilot (Bradley–Terry: a
// pick moves the winner up and the loser down, by more when it was a surprise), and the strengths are
// spread across 4 to 10 as suggested ratings, which the pilot then tunes and submits as their survey.
export const minPicks = 20;
export const maxPicks = 30;
export const suggestLow = 4;
export const suggestHigh = 10;

// `pick` is the pilot chosen, or null for "can't say"
export type Matchup = { a: number; b: number; pick: number | null };
const pairKey = (a: number, b: number) => (a < b ? a + ':' + b : b + ':' + a);

// Strengths for the pilots that appear in a decided pick. A gentle pull toward 0 keeps a pilot who won
// every pick from running off to infinity, and leaves a pilot seen once close to the middle.
export function fitStrengths(picks: Matchup[], pull = 0.1, rounds = 400) {
  const decided = picks.filter((m) => m.pick === m.a || m.pick === m.b);
  const s = new Map<number, number>();
  for (const m of decided) s.set(m.a, 0).set(m.b, 0);
  for (let round = 0; round < rounds; round++) {
    const step = new Map([...s.keys()].map((id) => [id, -pull * s.get(id)!]));
    for (const m of decided) {
      const [w, l] = m.pick === m.a ? [m.a, m.b] : [m.b, m.a];
      const surprise = 1 - 1 / (1 + Math.exp(s.get(l)! - s.get(w)!));
      step.set(w, step.get(w)! + surprise).set(l, step.get(l)! - surprise);
    }
    for (const [id, d] of step) s.set(id, s.get(id)! + 0.2 * d);
  }
  return s;
}

// Each rated pilot's suggestion: the weakest at 4, the strongest at 10, the rest in a straight line, in halves
export function suggestions(picks: Matchup[]) {
  const s = fitStrengths(picks);
  const values = [...s.values()];
  const low = Math.min(...values),
    high = Math.max(...values);
  return new Map(
    [...s].map(([id, v]) => [
      id,
      high - low < 1e-6 ? roundHalf((suggestLow + suggestHigh) / 2) : roundHalf(suggestLow + ((suggestHigh - suggestLow) * (v - low)) / (high - low)),
    ]),
  );
}

// Whether a rater may make another pick: up to 30, and past that only to meet a pilot they have never seen,
// such as one who signed up after they finished
export function canPick(pilots: number[], picks: Matchup[]) {
  if (pilots.length < 2) return false;
  if (picks.length < maxPicks) return true;
  const seen = new Set(picks.flatMap((m) => [m.a, m.b]));
  return pilots.some((id) => !seen.has(id));
}

// The next pair to show. The pilot this rater has seen least goes first, so everyone is met early and a
// new sign-up is met next. Their opponent is the one closest in strength they haven't been paired with,
// because a close pick says the most. Ties are broken by a shuffle that is the same on every reload.
export function nextMatchup(pilots: number[], picks: Matchup[], seed: number): [number, number] | null {
  if (pilots.length < 2) return null;
  const shown = new Set(picks.map((m) => pairKey(m.a, m.b)));
  const seen = new Map(pilots.map((id) => [id, 0]));
  for (const m of picks) for (const id of [m.a, m.b]) if (seen.has(id)) seen.set(id, seen.get(id)! + 1);
  const strength = fitStrengths(picks);
  let x = (seed * 2654435761 + picks.length * 40503) >>> 0;
  const jitter = new Map(pilots.map((id) => [id, ((x = (Math.imul(x ^ (x >>> 15), 2246822519) + id) >>> 0) % 1000) / 1000]));
  const order = [...pilots].sort((p, q) => seen.get(p)! - seen.get(q)! || jitter.get(p)! - jitter.get(q)!);
  for (const first of order) {
    const rivals = pilots.filter((id) => id !== first && !shown.has(pairKey(first, id)));
    if (!rivals.length) continue;
    const gap = (id: number) =>
      strength.has(first) && strength.has(id) ? Math.abs(strength.get(first)! - strength.get(id)!) : 1 + seen.get(id)!;
    rivals.sort((p, q) => gap(p) - gap(q) || seen.get(p)! - seen.get(q)! || jitter.get(p)! - jitter.get(q)!);
    return jitter.get(first)! < 0.5 ? [first, rivals[0]] : [rivals[0], first];
  }
  return null;
}
