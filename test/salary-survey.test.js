import test from 'node:test';
import assert from 'node:assert/strict';
import { canPick, fitStrengths, ladderScores, maxPicks, minPicks, nextMatchup, parseRating, ratingsCsv, roundHalf, salaries, suggestions, surveyOpen, trimmedMean, validSalary } from '../src/salary-survey.ts';
import { apply, season } from '../src/league.ts';
import { testStore } from './support/db.js';

test('salaries are whole or half numbers, and ratings are 0 to 10 in halves', () => {
  for (const n of [0, 0.25, 0.5, 1.5, 2, 3.5, 7.25, 8, 8.75, 10, 12]) assert.ok(validSalary(n), n + ' is a salary');
  for (const n of [-0.5, -0.25, 0.1, 1.3, 2.125, NaN, Infinity]) assert.ok(!validSalary(n), n + ' is not a salary');
  assert.equal(roundHalf(6.24), 6);
  assert.equal(roundHalf(6.25), 6.5);
  assert.equal(roundHalf(6.74), 6.5);
  assert.equal(parseRating(''), undefined);
  assert.equal(parseRating('unsure'), null);
  assert.equal(parseRating('7.5'), 7.5);
  assert.equal(parseRating('7.25'), 7.25);
  assert.ok(Number.isNaN(parseRating('7.3')));
  assert.ok(Number.isNaN(parseRating('11')));
});

test('the top and bottom 15% of ratings are dropped before averaging', () => {
  assert.equal(trimmedMean([]), null);
  // Below seven ratings, 15% is less than one rating and nothing is dropped
  assert.deepEqual(trimmedMean([2, 4, 6]), { mean: 4, dropped: 0 });
  // Seven ratings: one dropped from each end
  assert.deepEqual(trimmedMean([0, 5, 5, 6, 6, 7, 10]), { mean: 5.8, dropped: 2 });
  // Twenty ratings: three from each end
  const twenty = [...Array(17).fill(5), 10, 10, 10];
  assert.deepEqual(trimmedMean(twenty), { mean: 5, dropped: 6 });
});

test('ladder ratings are scaled across the pilots who have one', () => {
  const scores = ladderScores(new Map([[1, 480], [2, 280], [3, 380]]));
  assert.deepEqual([...scores.values()], [10, 0, 5]);
  assert.deepEqual([...ladderScores(new Map([[1, 300]])).values()], [5]);
});

test('a salary blends survey and ladder, counting only signed-up pilots and never a self-rating', () => {
  const players = { 1: 'Ace', 2: 'Bee', 3: 'Cee', 4: 'Dee' };
  const ratings = [
    { rater: 2, pilot: 1, rating: 8 },
    { rater: 3, pilot: 1, rating: 9 },
    { rater: 4, pilot: 1, rating: null },
    { rater: 1, pilot: 1, rating: 0 }, // themselves
    { rater: 99, pilot: 1, rating: 0 }, // withdrew
    { rater: 1, pilot: 2, rating: 4 },
    { rater: 1, pilot: 3, rating: 6 },
  ];
  const ladder = new Map([['ace', 480], ['bee', 280]]);
  const rows = Object.fromEntries(salaries(players, ratings, ladder).map((r) => [r.id, r]));
  // Ace: survey 8.5, ladder top (10): 0.7 × 8.5 + 0.3 × 10 = 8.95
  assert.equal(rows[1].survey, 8.5);
  assert.equal(rows[1].ratings, 2);
  assert.equal(rows[1].unsure, 1);
  assert.equal(rows[1].salary, 9);
  // Bee: survey 4, ladder bottom (0): 2.8
  assert.equal(rows[2].salary, 3);
  // Cee is not on the ladder: survey alone
  assert.equal(rows[3].ladderScore, null);
  assert.equal(rows[3].salary, 6);
  // Dee has no ratings yet
  assert.equal(rows[4].salary, null);
});

test('the answers export as CSV with names and what the head-to-heads suggested', () => {
  const suggested = new Map([[2, new Map([[1, 8]])]]);
  const csv = ratingsCsv({ 1: 'Ace, Jr', 2: 'Bee' }, [{ rater: 1, pilot: 2, rating: null, updatedAt: 'T' }, { rater: 2, pilot: 1, rating: 7.5, updatedAt: 'T' }], suggested);
  assert.equal(csv, 'rater_id,rater,pilot_id,pilot,suggested,rating,updated_at\n1,"Ace, Jr",2,Bee,,not sure,T\n2,Bee,1,"Ace, Jr",8,7.5,T\n');
});

// One rater making picks: `better` says which of two pilots they prefer, or null for "can't say"
function play(pilots, count, better, seed = 7) {
  const picks = [];
  for (let i = 0; i < count && canPick(pilots, picks); i++) {
    const pair = nextMatchup(pilots, picks, seed);
    if (!pair) break;
    picks.push({ a: pair[0], b: pair[1], pick: better(pair[0], pair[1]) });
  }
  return picks;
}
const rank = (values) => {
  const order = [...values.keys()].sort((x, y) => values[x] - values[y]);
  const r = []; order.forEach((id, i) => (r[id] = i)); return r;
};
const spearman = (a, b) => {
  const ra = rank(a), rb = rank(b), n = a.length;
  return 1 - (6 * ra.reduce((sum, x, i) => sum + (x - rb[i]) ** 2, 0)) / (n * (n * n - 1));
};

test('head-to-heads meet every pilot early, never repeat a pair, and stop at 30 picks', () => {
  const pilots = Array.from({ length: 21 }, (_, i) => i + 1);
  const picks = play(pilots, 100, (a, b) => Math.max(a, b));
  assert.equal(picks.length, maxPicks);
  assert.equal(new Set(picks.map((m) => Math.min(m.a, m.b) + ':' + Math.max(m.a, m.b))).size, picks.length);
  const firstEleven = new Set(picks.slice(0, 11).flatMap((m) => [m.a, m.b]));
  assert.equal(firstEleven.size, 21, 'everyone is met in the first eleven picks');
  // The same picks give the same next pair on every reload
  assert.deepEqual(nextMatchup(pilots, picks.slice(0, 5), 7), nextMatchup(pilots, picks.slice(0, 5), 7));
  // A pilot who signs up after the 30th pick is met next
  assert.ok(canPick([...pilots, 22], picks));
  assert.ok(nextMatchup([...pilots, 22], picks, 7).includes(22));
});

test('suggestions run from 4 for the lowest to 10 for the highest and follow the picks', () => {
  const pilots = Array.from({ length: 21 }, (_, i) => i + 1);
  // A rater who always prefers the higher number gets the rough order after 20 picks: each pilot is seen about twice
  const picks = play(pilots, minPicks, (a, b) => Math.max(a, b));
  const hint = suggestions(picks);
  const values = [...hint.values()];
  assert.equal(Math.min(...values), 4);
  assert.equal(Math.max(...values), 10);
  assert.ok(values.every((v) => Number.isInteger(v * 2)));
  const ids = [...hint.keys()];
  assert.ok(spearman(ids, ids.map((id) => hint.get(id))) > 0.7);
  // "Can't say" teaches nothing, and a pilot seen only in such picks gets no suggestion
  assert.equal(suggestions([{ a: 1, b: 2, pick: null }]).size, 0);
  assert.equal(fitStrengths([{ a: 1, b: 2, pick: 1 }]).get(1) > 0, true);
  // One pick: the winner and loser take the ends of the range
  assert.deepEqual([...suggestions([{ a: 1, b: 2, pick: 2 }])].sort(), [[1, 4], [2, 10]]);
});

test('survey answers are saved, changed, taken back and kept per rater', async (t) => {
  const store = await testStore(t);
  const s = season({ name: 'Survey' });
  await store.insert(s);
  await store.saveSalaryRatings(s.id, 1, [[2, 7.5], [3, null], [4, 3]]);
  // A quarter is kept exactly
  await store.saveSalaryRatings(s.id, 3, [[1, 6.75]]);
  assert.deepEqual((await store.salaryRatings(s.id, 3)).map((r) => r.rating), [6.75]);
  await store.saveSalaryRatings(s.id, 2, [[1, 9]]);
  await store.saveSalaryRatings(s.id, 1, [[2, 8], [4, undefined]]);
  const mine = await store.salaryRatings(s.id, 1);
  assert.deepEqual(mine.map(({ pilot, rating }) => [pilot, rating]), [[2, 8], [3, null]]);
  assert.equal((await store.salaryRatings(s.id)).length, 4);
  // Head-to-heads: one pick per pair, whichever way round it is shown
  assert.equal(await store.saveMatchup(s.id, 1, 3, 2, 3), true);
  assert.equal(await store.saveMatchup(s.id, 1, 2, 3, 2), false);
  assert.equal(await store.saveMatchup(s.id, 1, 4, 2, null), true);
  assert.deepEqual(
    (await store.salaryMatchups(s.id, 1)).map(({ a, b, pick }) => [a, b, pick]),
    [[3, 2, 3], [4, 2, null]],
  );
});

test('pilots are invited to the survey, and those who have started are told about each later sign-up until they rate them', async (t) => {
  const store = await testStore(t);
  const s = season({ name: 'Notices' });
  s.players = { 1: 'Ace', 2: 'Bee', 3: 'Cee' };
  await store.insert(s);
  // Ace has started; Bee has not
  await store.saveMatchup(s.id, 1, 2, 3, 2);
  await new Promise((done) => setTimeout(done, 30));
  const join = (id, name) => store.edit(s.id, (live) => { live.players[id] = name; (live.signups ??= {})[id] = new Date().toISOString(); });
  await join(4, 'Dee');
  const notices = async (player) => (await store.unreadAnnouncements(player)).map((a) => a.title + ': ' + a.detail.split(' ')[0]);
  assert.deepEqual(await notices(1), ['Suggest a salary for Dee: Dee']);
  // Pilots who have not started, the newcomer included, are invited to take the survey instead
  const invite = 'Suggest salaries for Notices: Pick';
  assert.deepEqual(await notices(2), [invite]);
  assert.deepEqual(await notices(4), [invite]);
  // A first pick, or a first submitted salary, ends the invitation
  await store.saveMatchup(s.id, 2, 1, 3, 1);
  assert.deepEqual(await notices(2), []);
  await store.saveSalaryRatings(s.id, 4, [[1, 7]]);
  assert.deepEqual((await notices(4)).filter((n) => n === invite), []);
  // Rating the newcomer, even "don't know", settles it; another sign-up brings another
  await store.saveSalaryRatings(s.id, 1, [[4, null]]);
  assert.deepEqual(await notices(1), []);
  await join(5, 'Eve');
  await join(6, 'Fay');
  assert.deepEqual((await notices(1)).sort(), ['Suggest a salary for Eve: Eve', 'Suggest a salary for Fay: Fay']);
  // A newcomer who withdraws takes their notice with them, and the draft closes the rest
  await store.edit(s.id, (live) => { delete live.players[6]; });
  assert.deepEqual(await notices(1), ['Suggest a salary for Eve: Eve']);
  assert.deepEqual(await notices(5), [invite]);
  await store.edit(s.id, (live) => { live.draftFinished = true; });
  assert.deepEqual(await notices(1), []);
  assert.deepEqual(await notices(5), []);
});

test('operators lock salaries in once every pilot has one, which closes the survey until they unlock them', async () => {
  const op = { id: 99, name: 'Operator', operator: true };
  const s = season({ name: 'Locks' });
  s.players = { 1: 'Ace', 2: 'Bee' };
  assert.equal(surveyOpen(s), true);
  apply(s, op, 'salaries', { 'pilot-1': '7' });
  assert.throws(() => apply(s, op, 'lockSalaries', { final: 'yes' }), /Still without one: Bee/);
  apply(s, op, 'salaries', { 'pilot-2': '5.5' });
  apply(s, op, 'lockSalaries', { final: 'yes' });
  assert.equal(s.salariesFinal, true);
  assert.equal(surveyOpen(s), false);
  assert.throws(() => apply(s, op, 'salary', { player: 1, salary: 8 }), /locked in/);
  assert.throws(() => apply(s, op, 'salaries', { 'pilot-1': '8' }), /locked in/);
  assert.throws(() => apply(s, { id: 1, name: 'Ace', operator: false }, 'lockSalaries', { final: 'no' }));
  apply(s, op, 'lockSalaries', { final: 'no' });
  assert.equal(s.salariesFinal, undefined);
  assert.equal(surveyOpen(s), true);
  apply(s, op, 'salaries', { 'pilot-1': '8' });
  assert.equal(s.salaries[1], 8);
  // A season without salaries has no survey
  apply(s, op, 'setFormation', { salaries: 'no' });
  assert.equal(surveyOpen(s), false);
});
