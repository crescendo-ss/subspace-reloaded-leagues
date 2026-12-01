import test from 'node:test';
import assert from 'node:assert/strict';
import { dollars, prizePool, tournamentId } from '../src/matcherino.ts';
import { apply, season } from '../src/league.ts';

const op = { id: 99, name: 'Operator', operator: true };

// Answers as Matcherino's API does, trimmed to the fields the site reads
const answer = (body, status = 200) => async () => Response.json({ status, body }, { status });
async function withFetch(fake, run) {
  const real = globalThis.fetch;
  globalThis.fetch = fake;
  try {
    return await run();
  } finally {
    globalThis.fetch = real;
  }
}

test('an operator names the tournament by its address or ID', () => {
  for (const input of ['228433', ' 228433 ', 'https://matcherino.com/tournaments/228433', 'matcherino.com/tournaments/228433/', 'https://www.matcherino.com/tournaments/228433?tab=rules'])
    assert.equal(tournamentId(input), 228433, input);
  for (const input of ['', '0', '-4', 'https://example.com/tournaments/228433', 'https://matcherino.com/teams/228433', 'abc'])
    assert.equal(tournamentId(input), null, input);
});

test('the prize pool command links and unlinks a tournament, for operators only', () => {
  const s = season({ name: 'Prizes' });
  apply(s, op, 'prizePool', { tournament: 'https://matcherino.com/tournaments/228433' });
  assert.equal(s.matcherino, 228433);
  assert.throws(() => apply(s, op, 'prizePool', { tournament: 'https://example.com/228433' }), /Matcherino tournament address or ID/);
  assert.equal(s.matcherino, 228433);
  assert.throws(() => apply(s, { id: 5, name: 'Pilot' }, 'prizePool', { tournament: '1' }), (e) => e.status === 403);
  apply(s, op, 'prizePool', { tournament: '' });
  assert.equal(s.matcherino, null);
});

test('the pot is read in cents from Matcherino, and anything unexpected shows no pot', async () => {
  let asked;
  const pool = await withFetch(async (url, init) => {
    asked = [String(url), init.next];
    return answer({ id: 228433, balance: 5000, meta: { goal: 100000 } })();
  }, () => prizePool(228433));
  assert.deepEqual(pool, { pot: 5000, goal: 100000, url: 'https://matcherino.com/tournaments/228433' });
  assert.deepEqual(asked, ['https://api.matcherino.com/__api/bounties/findById?id=228433', { revalidate: 60 }]);
  // No goal set
  assert.equal((await withFetch(answer({ id: 7, balance: 0, meta: {} }), () => prizePool(7))).goal, 0);
  for (const [why, fake] of [
    ['an error status', answer({ id: 7, balance: 5000 }, 500)],
    ['another tournament', answer({ id: 8, balance: 5000 })],
    ['a deleted tournament', answer({ id: 7, balance: 5000, isDeleted: true })],
    ['a pot that is not whole cents', answer({ id: 7, balance: '50.00' })],
    ['a negative pot', answer({ id: 7, balance: -1 })],
    ['a body that is not JSON', async () => new Response('<html>')],
    ['no answer at all', async () => { throw new TypeError('fetch failed'); }],
  ])
    assert.equal(await withFetch(fake, () => prizePool(7)), null, why);
});

test('amounts read as dollars, without cents when they are whole', () => {
  assert.deepEqual([5000, 100000, 1250, 0].map(dollars), ['$50', '$1,000', '$12.50', '$0']);
});
