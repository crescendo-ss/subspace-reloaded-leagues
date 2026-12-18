import Link from 'next/link';
import { loadLeagueHome } from '@/app/data';
import { absoluteUrl, jsonLd, leagueMetadata } from '@/app/seo';
import { database } from '@/src/runtime';
import { dollars, prizePool } from '@/src/matcherino';
import { CaptainInterest, MatchRows, Panel, Rankings, SignUp, WaitingPanel, seriesLabel, squad } from '@/components/league';
import { checkInTime, hasConfirmedTime, isUpcoming, MatchCard } from '@/components/match-card';
import { Icon } from '@/components/symbols';
import { SeasonTimeline } from '@/components/season-timeline';
import { Deadline } from '@/components/interactive';
import { Trophy } from '@/components/trophy';
import { Breadcrumbs } from '@/components/breadcrumbs';
import { SurveyPrompt } from '@/components/survey-prompt';
import { surveyProgress } from '@/src/service';

export const generateMetadata = ({ params }: { params: Promise<{ league: string }> }) =>
  leagueMetadata(params, '', ({ league }) => league.name, ({ league, season }) => {
    const competition = league.name + ' in Subspace Reloaded';
    if (!season) return 'Browse seasons and championship history for ' + competition + '.';
    if (season.draft) return 'Follow the live ' + season.name + ' draft for ' + competition + '. See picks and squad rosters.';
    if (season.canSignUp && !season.matches.length) {
      return 'Sign-ups are open for ' + season.name + ' of ' + competition + '. See the pilot roster, draft details, and season rules.';
    }
    if (season.champion) return 'See the ' + season.name + ' champion, match results, and standings for ' + competition + '.';
    if (season.closed) return 'Browse the ' + season.name + ' archive and past seasons of ' + competition + '.';
    if (!season.matches.length) return 'See the ' + season.name + ' rules and draft details for ' + competition + '.';
    return 'Follow the ' + season.name + ' schedule, results, standings, and playoffs for ' + competition + '.';
  });
export default async function LeagueHome({ params }: { params: Promise<{ league: string }> }) {
  const { season: s, actor, league, seasons } = await loadLeagueHome(params);
  const settings = actor?.admin && <Link href={'/' + league.slug + '/manage'}>League settings</Link>;
  if (!s) return (
    <div className="league-home">
      <Breadcrumbs items={[[league.name, '/' + league.slug]]} />
      <header className="page-head"><h1>{league.name}</h1>{league.tagline && <p>{league.tagline}</p>}</header>
      <p>No season has been announced.</p>
      {actor?.operator && <p><Link href={'/' + league.slug + '/seasons/new'}>Start a new season</Link></p>}
      {settings}
    </div>
  );

  const base = s.base;
  const preseason = !s.matches.length && !s.over;
  const enlisted = actor && Object.hasOwn(s.players, actor.id);
  const survey = enlisted ? await surveyProgress(actor, s.id) : null;
  const now = Date.now();
  const upcoming = s.matches.filter(isUpcoming).filter((m) => {
    const attempt = m.attempts.at(-1);
    return m.proposal || !attempt || Date.parse(attempt.startsBy) >= now;
  });
  // Matches with an agreed time lead, soonest first; the rest are still being arranged
  const [next, ...booked] = upcoming.filter(hasConfirmedTime)
    .sort((a, b) => (checkInTime(a) ?? 'z').localeCompare(checkInTime(b) ?? 'z') || a.number - b.number);
  const arranging = upcoming.filter((m) => !hasConfirmedTime(m)).sort((a, b) => a.round - b.round || a.number - b.number);
  const round = (m: (typeof upcoming)[number]) => (m.series ? seriesLabel(m.series, s) + ' · Game ' + m.round : 'Round ' + m.round);
  const registrationOpen = s.canSignUp;

  const banner = preseason || s.over;
  // Mid-season the page is titled with the league's name; a banner carries its own title
  const seasonLine = banner ? (
    <p className="season-line">
      <strong>{league.name}</strong>
      <span><Link href={base}>{s.name}</Link></span>
      {league.tagline && <span>{league.tagline}</span>}
    </p>
  ) : (
    <header className="page-head">
      <h1>{league.name}</h1>
      <p><Link href={base}>{s.name}</Link>{league.tagline && ' · ' + league.tagline}</p>
    </header>
  );
  // In the order pilots signed up; one without a recorded time (an imported roster) keeps its place by ID, ahead of the rest
  const joined = (id: string) => s.signups?.[Number(id)] ?? '';
  const signedUp = Object.entries(s.players).sort(([a], [b]) => joined(a).localeCompare(joined(b)));
  const showSignups = preseason && !s.draft;
  // Pilots who said they are willing to captain, in the same sign-up order as the roster
  const willing = new Set(s.volunteers ?? []);
  const captainHopefuls = signedUp.filter(([id]) => willing.has(Number(id)));
  const priorSeason = seasons.find((_, index) => seasons[index - 1]?.id === s.id);
  const [priorTitle] = showSignups && signedUp.length && priorSeason
    ? await (await database()).championships(priorSeason.id)
    : [];
  const returningChampions = new Set(priorTitle?.roster);
  // The crowdfunded pot, when the season has one and Matcherino answers
  const pool = preseason && s.matcherino ? await prizePool(s.matcherino) : null;
  // The last few results, newest first, to sit beside what is coming
  const ended = (m: (typeof s.matches)[number]) => m.attempts.at(-1)?.endedAt ?? m.result?.recordedAt ?? '';
  const latest = s.matches.filter((m) => m.result).sort((a, b) => ended(b).localeCompare(ended(a)) || b.number - a.number).slice(0, 4);
  return (
    <div className="league-home">
      <Breadcrumbs items={[[league.name, '/' + league.slug]]} />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLd({
          '@context': 'https://schema.org',
          '@type': 'SportsOrganization',
          name: league.name,
          description: league.tagline || undefined,
          sport: 'Subspace Reloaded',
          url: absoluteUrl('/' + league.slug),
        })}
      />
      {preseason ? (
        <section className="season-entry hero signup-hero">
          <img src="/images/hero.webp" alt="" fetchPriority="high" />
          {seasonLine}
          <h1>{s.draft ? 'Draft in progress' : enlisted ? 'You’re signed up' : registrationOpen ? 'Sign up for ' + s.name : 'Registration closed'}</h1>
          {showSignups && !s.draftFinished && s.draftAt && (
            <div className="draft-date">
              <Link href={base + '/draft'}>Draft starts</Link>
              <Deadline iso={s.draftAt} expired="Waiting for the draft to open" />
            </div>
          )}
          {pool && (
            <p className="prize-pool">
              <span>Prize pool</span>
              <strong>{dollars(pool.pot)}</strong>
              {pool.goal > 0 && <span>of {dollars(pool.goal)} goal</span>}
              <a href={pool.url}>Contribute on Matcherino</a>
            </p>
          )}
          {s.draft ? <Link className="button primary" href={base + '/draft'}>Open draft room</Link>
            : enlisted ? <>
              {survey && survey.stage !== 'done' && (
                <p className="survey-cta">
                  {survey.stage === 'new' ? 'Help set salaries before the draft.' : 'Your salary survey isn’t finished.'}
                  <SurveyPrompt href={base + '/salaries'} progress={survey} />
                </p>
              )}
              <CaptainInterest s={s} pilot={actor!.id} />
              <Link className="arrow-link" href={base}>Season overview</Link>
            </>
            : registrationOpen ? <SignUp s={s} next={'/' + league.slug} />
            : <p className="lead">The match schedule hasn’t been set yet.</p>}
        </section>
      ) : s.champion ? (
        <section className="season-entry hero">
          <img src="/images/hero.webp" alt="" fetchPriority="high" />
          {seasonLine}
          <h1>Season complete</h1>
          <p className="lead">Champion · <Link href={base + '/squads/' + squad(s, s.champion).slug}>{squad(s, s.champion).name}</Link></p>
          <Link className="arrow-link" href={base + '/schedule?view=results'}>Match results <Icon name="arrow" /></Link>
        </section>
      ) : s.closed ? (
        <section className="season-entry hero">
          <img src="/images/hero.webp" alt="" fetchPriority="high" />
          {seasonLine}
          <h1>Season closed</h1>
          <p className="lead">{s.name} ended without a champion.</p>
          <Link className="arrow-link" href={base}>Season review <Icon name="arrow" /></Link>
        </section>
      ) : seasonLine}
      {s.over && (
        <p className="between-seasons">
          The next season has not been announced. <Link href={'/' + league.slug + '/seasons'}>Past seasons</Link>
          {actor?.operator && <> · <Link href={'/' + league.slug + '/seasons/new'}>Start a new season</Link></>}
          {settings && <> · {settings}</>}
        </p>
      )}
      {/* Anything waiting on the person signed in comes before the league's own news */}
      <WaitingPanel s={s} actor={actor} />
      {/* A season that is still taking pilots says so, wherever in the season it is */}
      {!preseason && s.canSignUp && !enlisted && !actor?.operator && (
        <aside className="sign-in-prompt" aria-label="Sign up">
          <div>
            <strong>Sign-ups for {s.name} are still open</strong>
          </div>
          <SignUp s={s} next={'/' + league.slug} />
        </aside>
      )}
      <SeasonTimeline s={s} />
      {showSignups && captainHopefuls.length > 0 && (
        <section id="captains" className="signup-roster" aria-labelledby="captain-hopefuls-title">
          <Panel framed title={<><span id="captain-hopefuls-title">Willing to captain</span><small>{captainHopefuls.length} {captainHopefuls.length === 1 ? 'pilot' : 'pilots'}</small></>}>
            <ul className="name-list">
              {captainHopefuls.map(([id, name]) => (
                <li key={id}>
                  <Link href={'/' + league.slug + '/pilots/' + id} title={name}>{name}</Link>
                  {priorTitle && returningChampions.has(Number(id)) && <Trophy label={'Champion · ' + priorTitle.name} />}
                </li>
              ))}
            </ul>
          </Panel>
        </section>
      )}
      {showSignups && (
        <section id="signed-up" className="signup-roster" aria-labelledby="signup-roster-title">
          <Panel framed title={<><span id="signup-roster-title">Signed-up pilots</span>{signedUp.length > 0 && <small>{signedUp.length} signed up</small>}</>}>
            {signedUp.length ? (
              <ul className="name-list">
                {signedUp.map(([id, name]) => (
                  <li key={id}>
                    <Link href={'/' + league.slug + '/pilots/' + id} title={name}>{name}</Link>
                    {priorTitle && returningChampions.has(Number(id)) && <Trophy label={'Champion · ' + priorTitle.name} />}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No one has signed up yet.</p>
            )}
          </Panel>
        </section>
      )}
      {showSignups && (
        <Panel framed title="Season format" action={<Link href={base + '/playoffs#rules'}>Full rules <Icon name="arrow" /></Link>}>
          <dl className="rules-summary">
            <div><dt>Matches</dt><dd>{s.minPerTeam}v{s.minPerTeam} · {s.minPerTeam} pilots minimum</dd></div>
            <div><dt>Playoff field</dt><dd>Top {s.playoffSpots} squads</dd></div>
            <div><dt>Playoff series</dt><dd>{s.format === 'double' ? 'Double' : 'Single'} elimination · Best of {s.bestOf}</dd></div>
          </dl>
        </Panel>
      )}
      <div className="home-layout">
        {!preseason && !s.over && (
          <section className="home-schedule">
            <header className="home-section-head">
              <h2>Upcoming matches</h2>
              <Link href={base + '/schedule'}>Full schedule <Icon name="arrow" /></Link>
            </header>
            {!upcoming.length && <p className="empty-box">No upcoming matches are scheduled.</p>}
            {next && <MatchCard season={s} match={next} variant="feature" context={'Next match · ' + round(next)} />}
            {booked.length > 0 && <ul className="match-cards">
              {booked.slice(0, 2).map((m) => <li key={m.id}><MatchCard season={s} match={m} context={round(m)} /></li>)}
            </ul>}
            {arranging.length > 0 && <MatchRows s={s} matches={arranging.slice(0, 4)} />}
            {latest.length > 0 && (
              <>
                <header className="home-section-head home-results">
                  <h2>Latest results</h2>
                  <Link href={base + '/schedule?view=results'}>All results <Icon name="arrow" /></Link>
                </header>
                <MatchRows s={s} matches={latest} />
              </>
            )}
          </section>
        )}
        {!preseason && s.squads.length > 0 && (
          <Panel framed title={s.champion ? 'Final standings' : 'Current standings'} action={<Link href={base + '/standings'}>Full standings <Icon name="arrow" /></Link>}>
            <Rankings s={s} compact />
          </Panel>
        )}
      </div>
    </div>
  );
}
