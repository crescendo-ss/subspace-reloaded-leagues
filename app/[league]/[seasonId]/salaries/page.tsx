import Link from 'next/link';
import { noIndex } from '@/app/seo';
import { loadLeaguePage, type LeaguePage } from '@/app/data';
import { Command, Disclosure, Panel, SignInPrompt, Table } from '@/components/league';
import { Matchup } from '@/components/matchup';
import { SeasonBreadcrumbs } from '@/components/breadcrumbs';
import { salaryResults, salarySurvey } from '@/src/service';
import { ladderUrl, reloadedProfile } from '@/src/ladder';
import { maxPicks, minPicks, ratingSteps, rubric, suggestLow, suggestHigh, surveyWeight, trimShare } from '@/src/salary-survey';

export const metadata = { title: 'Salary survey', ...noIndex };

const half = (n: number | null, digits = 1) => (n === null ? '–' : n.toFixed(digits));

export default async function SalarySurvey(props: LeaguePage) {
  const { season: s, actor, demo } = await loadLeaguePage(props, 'salaries');
  const survey = await salarySurvey(actor, s.id);
  const results = actor?.operator ? await salaryResults(actor, s.id) : null;
  const pilot = (id: number) => ({ id, name: s.players[id], profile: reloadedProfile(s.players[id]) });
  // Everyone but the rater, in the order their head-to-heads suggest. Pilots without a suggestion (never
  // compared, or only "can't say") come last.
  const pilots = Object.keys(s.players)
    .map(Number)
    .filter((id) => id !== survey.rater)
    .sort(
      (a, b) =>
        (survey.suggested.get(b) ?? -1) - (survey.suggested.get(a) ?? -1) ||
        (survey.answers.get(b) ?? -1) - (survey.answers.get(a) ?? -1) ||
        s.players[a].localeCompare(s.players[b]),
    );
  const submitted = pilots.filter((id) => survey.answers.has(id)).length;
  const tuned = pilots.filter((id) => {
    const mine = survey.answers.get(id), hint = survey.suggested.get(id);
    return typeof mine === 'number' && hint !== undefined && mine !== hint;
  }).length;
  const unanswered = pilots.length - submitted;
  const ready = survey.picks >= minPicks || submitted > 0;
  const next = s.base + '/salaries';
  const change = (id: number) => {
    const mine = survey.answers.get(id), hint = survey.suggested.get(id);
    if (mine === undefined) return <span className="muted">Not submitted</span>;
    if (mine === null) return <span className="muted">Don’t know</span>;
    if (hint === undefined) return <span className="muted">Your own</span>;
    const d = mine - hint;
    return d === 0 ? <span className="muted">As suggested</span> : <b className={d > 0 ? 'tune-up' : 'tune-down'}>{(d > 0 ? '+' : '−') + Math.abs(d)}</b>;
  };
  return (
    <>
      <SeasonBreadcrumbs season={s} items={[['Draft room', s.base + '/draft'], ['Salary survey', next]]} />
      <header className="page-head">
        <h1>Salary survey</h1>
        <p>Head-to-heads, then tune your ratings · Operators see your answers</p>
      </header>

      <Panel framed title="How it works">
        <ol className="survey-steps">
          <li><b>Pick.</b> You’re shown two pilots at a time: pick the one you’d rather have on your squad. Make {minPicks} to {maxPicks} picks. Choose “Can’t say” for a pair you don’t know well enough.</li>
          <li><b>Check the suggestion.</b> Your picks put the pilots in a rough order and suggest a rating for each, from {suggestLow} for the one you rate lowest to {suggestHigh} for the highest.</li>
          <li><b>Tune and submit.</b> Change any rating you disagree with, from 0 to 10 in halves, and submit. What you submit is what counts.</li>
        </ol>
        <p className="muted">
          A salary is {Math.round(surveyWeight * 100)}% this survey and {Math.round((1 - surveyWeight) * 100)}% the{' '}
          <a href={ladderUrl} target="_blank" rel="noreferrer">4v4 ladder</a>. For each pilot the top and bottom {Math.round(trimShare * 100)}% of
          submitted ratings are dropped before the rest are averaged. The survey isn’t anonymous: only the league’s operators see
          answers, with the name of the pilot who gave them.
        </p>
        <Disclosure title="What the ratings mean">
          <dl className="survey-rubric">
            {rubric.map((band) => (
              <div key={band.range}>
                <dt><b>{band.range}</b> {band.label}</dt>
                <dd>{band.text}</dd>
              </div>
            ))}
          </dl>
        </Disclosure>
      </Panel>

      {!actor ? (
        <SignInPrompt demo={demo} next={next} title="Sign in to take the salary survey">
          Only pilots signed up for {s.name} can rate.
        </SignInPrompt>
      ) : !survey.rater ? (
        <p className="notice">Only pilots signed up for {s.name} take the salary survey.</p>
      ) : !survey.open ? (
        <p className="notice">The salary survey closed when the draft started.</p>
      ) : (
        <>
          <Panel framed title={<>Head-to-heads<small>{survey.picks} of {survey.picks > maxPicks ? survey.picks : minPicks + '–' + maxPicks}</small></>}>
            {survey.next ? (
              <>
                <Matchup key={survey.next.join('-')} seasonId={s.id} a={pilot(survey.next[0])} b={pilot(survey.next[1])} />
                <p className="muted">
                  {survey.picks < minPicks
                    ? minPicks - survey.picks + ' more ' + (minPicks - survey.picks === 1 ? 'pick' : 'picks') + ' until your suggested ratings appear.'
                    : 'Your suggestions are below. More picks sharpen them, up to ' + maxPicks + '.'}
                </p>
              </>
            ) : (
              <p className="muted">
                You’ve made your picks. If more pilots sign up, a few more head-to-heads will appear here so you can place them.
              </p>
            )}
          </Panel>

          {ready && (
            <Panel
              framed
              title={<>Your ratings<small>{submitted} of {pilots.length} submitted</small></>}
            >
              <p className="muted">
                {submitted === 0
                  ? 'Not submitted yet. Each rating starts at your suggestion: change any you disagree with, then submit. Nothing counts until you do.'
                  : (tuned ? 'You changed ' + tuned + (tuned === 1 ? ' rating' : ' ratings') + ' from the suggestion. ' : 'Your ratings match the suggestions. ') +
                    (unanswered ? unanswered + (unanswered === 1 ? ' pilot has' : ' pilots have') + ' no submitted rating yet, such as a new sign-up.' : '')}
              </p>
              <Command s={s} command="rateSalaries" label={submitted ? 'Save ratings' : 'Submit ratings'} weight="primary">
                <Table
                  numericFrom={2}
                  columnClass={(i) => (i === 0 ? 'rank' : undefined)}
                  headers={['#', 'Pilot', 'Suggested', 'Your rating', 'Change']}
                  hints={{ Suggested: 'From your head-to-heads: ' + suggestLow + ' for the lowest, ' + suggestHigh + ' for the highest', Change: 'Your rating against the suggestion' }}
                  rows={pilots.map((id, i) => {
                    const answer = survey.answers.get(id), hint = survey.suggested.get(id);
                    const start = answer !== undefined ? (answer === null ? 'unsure' : String(answer)) : hint !== undefined ? String(hint) : '';
                    return [
                      hint === undefined ? '' : i + 1,
                      <a key={id} href={reloadedProfile(s.players[id])} target="_blank" rel="noreferrer" className="plain-link">{s.players[id]}</a>,
                      hint ?? <span className="muted" title="Not compared yet, or only “Can’t say”">–</span>,
                      // Keyed by what it starts at, so after saving it remounts as the choice the form resets to
                      <select key={start} name={'pilot-' + id} defaultValue={start} aria-label={'Rating for ' + s.players[id]}>
                        <option value="">–</option>
                        <option value="unsure">Don’t know</option>
                        {ratingSteps.map((n) => (
                          <option key={n} value={n}>{n}</option>
                        ))}
                      </select>,
                      change(id),
                    ];
                  })}
                />
              </Command>
            </Panel>
          )}
        </>
      )}

      {results && (
        <>
          <Panel
            framed
            title="Salaries from the survey"
            action={
              <a className="button quiet" download={s.slug + '-salary-ratings.csv'} href={'data:text/csv;charset=utf-8,' + encodeURIComponent(results.csv)}>
                Download every answer
              </a>
            }
          >
            <p className="muted">
              Operators only. {Math.round(surveyWeight * 100)}% the trimmed survey average and {Math.round((1 - surveyWeight) * 100)}% the
              ladder, rounded to the nearest half. The ladder score puts the highest-rated signed-up pilot at 10 and the lowest at 0; a
              pilot not in the ladder’s top 100 is paid on the survey alone.
              {!results.ladderRead && <strong> The ladder could not be read just now, so these are survey only.</strong>}
            </p>
            <Table
              numericFrom={1}
              headers={['Pilot', 'Ratings', 'Don’t know', 'Survey', 'Ladder', 'Ladder score', 'Salary', 'Now']}
              hints={{
                Ratings: 'Ratings given, before the top and bottom ' + Math.round(trimShare * 100) + '% are dropped',
                Survey: 'Average of the ratings that were kept',
                Ladder: 'Rating on the 4v4 ladder',
                'Ladder score': 'The ladder rating on 0–10, across signed-up pilots',
                Now: 'The salary the season holds now',
              }}
              rows={results.rows.map((r) => [
                <a key={r.id} href={reloadedProfile(r.name)} target="_blank" rel="noreferrer" className="plain-link">{r.name}</a>,
                r.ratings + (r.dropped ? ' (' + r.dropped + ' dropped)' : ''),
                r.unsure,
                half(r.survey, 2),
                r.ladder === null ? '–' : r.ladder,
                half(r.ladderScore),
                r.salary === null ? '–' : <b>{r.salary}</b>,
                Number.isFinite(s.salaries[r.id]) ? s.salaries[r.id] : '–',
              ])}
            />
            {survey.open && results.rows.some((r) => r.salary !== null) && (
              <Command
                s={s}
                command="salaries"
                label="Set these as the season’s salaries"
                fields={Object.fromEntries(results.rows.flatMap((r) => (r.salary === null ? [] : [['pilot-' + r.id, String(r.salary)]])))}
              />
            )}
          </Panel>
          <Panel framed title="Who has answered">
            <ul className="pilot-grid">
              {results.raters.map((r) => (
                <li key={r.id}>
                  <span><Link href={'/' + s.leagueSlug + '/pilots/' + r.id}>{r.name}</Link></span>
                  <b>{r.answered} / {r.of}</b>
                </li>
              ))}
            </ul>
          </Panel>
        </>
      )}
    </>
  );
}
