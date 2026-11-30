import { methodOf } from '@/src/formation';
import { auctionOpeningBid } from '@/src/draft';
import type { SeasonView } from '@/src/service';
import { playoffPicture, trials } from '@/src/projection';
import { seasonMetadata } from '@/app/seo';
import { SeasonBreadcrumbs } from '@/components/breadcrumbs';
import Link from 'next/link';
import { loadLeaguePage, type LeaguePage } from '@/app/data';
import { ClinchTag, CutoffLabel, Difference, Disclosure, LeagueRuleRows, Panel, Table, differenceHint, squad } from '@/components/league';
import { playoffStatus } from '@/src/clinch';
import { Bracket } from '@/components/bracket';
import { bracket } from '@/src/competition';
import { seedOrder } from '@/src/bracket-layout';
export const generateMetadata = (props: LeaguePage) =>
  seasonMetadata(props, 'playoffs', 'Playoffs', ({ season: s }) =>
    'Playoffs for ' + s.name + ' in the ' + s.leagueName + ' Subspace league: the race for the top ' + s.playoffSpots + ', qualification odds, the bracket and the qualification rules.');
export default async function Playoffs(props: LeaguePage) {
  const { season: s } = await loadLeaguePage(props, 'playoffs');
  const picture = playoffPicture(s);
  // Before seeding, draw the bracket the current standings would produce
  const series = s.bracket.length
    ? s.bracket
    : s.squads.length >= 2
      ? bracket(picture.table.slice(0, s.playoffSpots).map((t) => t.id), s.format)
      : [];
  // The race for the last place: the squad holding it and the first one outside
  const lastIn = picture.table.length > s.playoffSpots ? picture.table[s.playoffSpots - 1] : undefined;
  const firstOut = picture.table[s.playoffSpots];
  const settled = playoffStatus(picture.table, s.matches, s.playoffSpots);
  // The simulation can land on 100% or 0% for a squad whose place is not yet certain; say so only when it is
  const odds = (id: string) => {
    const chance = picture.chances.get(id)!;
    const status = settled.get(id)?.kind;
    if (chance >= 0.9995 && status !== 'seed' && status !== 'in') return '>99.9%';
    if (chance < 0.0005 && status !== 'out') return '<0.1%';
    return (100 * chance).toFixed(1) + '%';
  };
  // Seed numbers come from the opening round, whose slots run in seeded bracket order
  const opening = series.filter((n) => n.stage === 'Upper' && n.round === 1).flatMap((n) => n.sources);
  const order = seedOrder(opening.length);
  const seeding = new Map(opening.flatMap((ref, i) => ('seed' in ref && ref.seed ? [[ref.seed, order[i]] as const] : [])));
  const format = (s.format === 'double' ? 'Double' : 'Single') + ' elimination · Best of ' + s.bestOf;
  // With a field that is not a power of two, the top seeds skip the first round
  const byes = 2 ** Math.ceil(Math.log2(Math.max(2, s.playoffSpots))) - s.playoffSpots;
  return (
    <>
      <SeasonBreadcrumbs season={s} items={[['Playoffs', s.base + '/playoffs']]} />
      <header className="page-head">
        <h1>Playoffs</h1>
        <p>
          {format}
          {s.champion && <span className="champion"> · Champion: {squad(s, s.champion).name}</span>}
        </p>
      </header>
      {!s.bracket.length && s.squads.length >= 2 && (
        <Panel framed title="Playoff race">
          {lastIn && firstOut && s.matches.length > 0 && (
            <p className="race-lead">
              {lastIn.name} holds the final playoff spot at {odds(lastIn.id)} to qualify, with {firstOut.name} next
              in line at {odds(firstOut.id)}.
            </p>
          )}
          <Table
            numericFrom={2}
            columnClass={(i) => (i === 0 ? 'rank' : i === 4 ? 'odds-col' : undefined)}
            rowClass={(i) => (i === s.playoffSpots - 1 && i < picture.table.length - 1 ? 'cutoff' : i >= s.playoffSpots ? 'outside' : undefined)}
            headers={['Seed', 'Squad', 'W–L–D', '+/−', 'Playoff odds']}
            hints={{
              Seed: 'Seeds follow win–loss record, then head-to-head results, then kill differential',
              'W–L–D': 'Wins, losses, draws',
              '+/−': differenceHint,
              'Playoff odds':
                'Chance of qualifying across ' +
                trials.toLocaleString('en-US') +
                ' simulated finishes, using regular-season records and the remaining schedule. Small samples are pulled toward even odds.',
            }}
            rows={picture.table.map((t, i) => [
              i + 1,
              <>
                <Link href={s.base + '/squads/' + squad(s, t.id).slug} className="plain-link">
                  {t.name}
                </Link>
                <ClinchTag status={settled.get(t.id)} />
              </>,
              [t.wins, t.losses, t.draws].join('–'),
              <Difference value={t.killDiff} />,
              <>
                {s.matches.length ? (
                  <span className="odds">
                    <i style={{ width: 100 * picture.chances.get(t.id)! + '%', ['--p' as string]: 100 * picture.chances.get(t.id)! + '%' }} />
                    {odds(t.id)}
                  </span>
                ) : (
                  'Awaiting schedule'
                )}
                {i === s.playoffSpots - 1 && i < picture.table.length - 1 && <CutoffLabel spots={s.playoffSpots} />}
              </>,
            ])}
          />
        </Panel>
      )}
      {!s.bracket.length && s.squads.length < 2 && <p>Seedings appear once two squads are entered.</p>}
      {series.length > 0 && (
        <Panel title={s.bracket.length ? 'Bracket' : 'Projected bracket'}>
          {!s.bracket.length && (
            <p>
              If the season ended today. The top {s.playoffSpots} squads in the standings qualify, and the bracket is
              set once every regular-season match has a result.
            </p>
          )}
          <Bracket
            series={series}
            bestOf={s.bestOf}
            champion={s.champion}
            seed={(id) => seeding.get(id)}
            name={(id) => <Link href={s.base + '/squads/' + squad(s, id).slug}>{squad(s, id).name}</Link>}
            games={(id) => {
              const games = s.matches.filter((m) => m.series === id);
              return games.length
                ? games.map((m) => (
                    <Link key={m.id} className="chip" href={s.base + '/matches/' + m.number}>
                      Game {m.round}
                    </Link>
                  ))
                : null;
            }}
          />
        </Panel>
      )}
      {/* Before a bracket exists the rules are the page; once it does they fold away under it */}
      {s.bracket.length ? (
        <Disclosure title="Season rules"><Rules s={s} byes={byes} /></Disclosure>
      ) : (
        <Panel framed title="Season rules"><Rules s={s} byes={byes} /></Panel>
      )}

    </>
  );
}

function Rules({ s, byes }: { s: SeasonView; byes: number }) {
  const method = methodOf(s);
  const leagueRules = s.rules ?? [];
  const draftLimits = method.kind === 'live' ? [
    method.draft?.format === 'auction' && (s.formation.credits ?? 100) + ' credits per squad. Nominations open at ' + auctionOpeningBid + ' credit.',
    s.formation.squadSize && s.formation.squadSize + ' pilots per squad.',
    s.formation.salaries !== false && s.formation.cap && 'Total salary for the first ' + s.formation.cap.picks + ' picks is capped at ' + s.formation.cap.salary + '.',
    s.formation.clock && s.formation.clock + ' seconds per ' + (method.draft?.format === 'auction' ? 'nomination or bid' : 'pick') + '.',
  ].filter((limit) => typeof limit === 'string') : [];

  return (
    <div className="season-rules" id="rules">
      {leagueRules.length > 0 && (
        <>
          <h3>League rules</h3>
          <dl className="rules"><LeagueRuleRows rules={leagueRules} /></dl>
          <h3>Competition settings</h3>
        </>
      )}
      <dl className="rules">
        <div>
          <dt>Squad formation</dt>
          <dd>
            <p><strong>{method.label}.</strong> {method.summary}.</p>
            {draftLimits.length > 0 && <ul>{draftLimits.map((limit) => <li key={limit}>{limit}</li>)}</ul>}
          </dd>
        </div>
        <div>
          <dt>Standings</dt>
          <dd>
            <p>Each squad plays every opponent. Regular-season standings rank squads by most wins, then fewest losses. Draws count as neither. Break ties in this order.</p>
            <ol>
              <li><strong>Head-to-head wins.</strong> Recheck the results among squads that remain tied.</li>
              <li><strong>Kill differential</strong> across the regular season.</li>
              <li><strong>Squad name</strong> in alphabetical order.</li>
            </ol>
          </dd>
        </div>
        <div>
          <dt>Playoff seeding</dt>
          <dd>
            <p>The top <strong>{s.playoffSpots} squads</strong> qualify. Final regular-season standings set the seeds.</p>
            <p>
              The bracket pairs high seeds with low seeds and places the top two in opposite halves.
              {byes > 0 && <> The top {byes === 1 ? 'seed skips' : byes + ' seeds skip'} round one.</>}
            </p>
          </dd>
        </div>
        <div>
          <dt>Playoff series</dt>
          <dd>
            <p>
              <strong>{s.format === 'double' ? 'Double' : 'Single'} elimination.</strong>{' '}
              {s.format === 'double'
                ? 'A second series loss eliminates a squad. If the lower-bracket winner beats the unbeaten finalist, they play a deciding series.'
                : 'One series loss eliminates a squad.'}
            </p>
            <p>
              <strong>Best of {s.bestOf}.</strong>{' '}
              {s.bestOf > 1 && 'First to ' + (s.bestOf + 1) / 2 + ' wins. '}
              Drawn games leave the series score unchanged.
            </p>
          </dd>
        </div>
        <div>
          <dt>Qualification status</dt>
          <dd>Clinched squads are guaranteed a playoff spot. Eliminated squads are out of contention.</dd>
        </div>
        <div>
          <dt>Roster moves</dt>
          <dd>
            <p>
              <strong>Trades.</strong> Outside the draft, captains may agree to swap one non-captain from each squad.
              {s.reviewTrades ? ' A league operator must approve the trade.' : ' An accepted trade takes effect immediately.'}
            </p>
            <p>
              <strong>Releases.</strong> Outside the draft, a captain may release a pilot from their squad.
              Keep at least {s.minPerTeam} pilots for any match already booked.
            </p>
          </dd>
        </div>
      </dl>
    </div>
  );
}
