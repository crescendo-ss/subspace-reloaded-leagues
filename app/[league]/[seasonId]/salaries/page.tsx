import Link from 'next/link';
import { noIndex } from '@/app/seo';
import { loadLeaguePage, type LeaguePage } from '@/app/data';
import { Command, Disclosure, Panel, SignInPrompt, Table } from '@/components/league';
import { Matchup, PickMeter } from '@/components/matchup';
import { RatingTuner, type TunerRow } from '@/components/rating-tuner';
import { SeasonBreadcrumbs } from '@/components/breadcrumbs';
import { salaryResults, salarySurvey } from '@/src/service';
import { ladderUrl, reloadedProfile } from '@/src/ladder';
import { maxPicks, minPicks, rubric, suggestLow, suggestHigh, surveyWeight, trimShare } from '@/src/salary-survey';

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
  const unanswered = pilots.length - submitted;
  const ready = survey.picks >= minPicks || submitted > 0;
  const next = s.base + '/salaries';
  const rows: TunerRow[] = pilots.map((id) => {
    const answer = survey.answers.get(id), hint = survey.suggested.get(id);
    return {
      ...pilot(id),
      suggested: hint,
      start: answer !== undefined ? (answer === null ? 'unsure' : String(answer)) : hint !== undefined ? String(hint) : '',
      saved: answer !== undefined,
    };
  });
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
          <Panel framed title={<>Head-to-heads<small>{survey.picks} {survey.picks === 1 ? 'pick' : 'picks'}</small></>}>
            <PickMeter picks={survey.picks} min={minPicks} max={maxPicks} />
            {survey.next ? (
              <>
                <Matchup key={survey.next.join('-')} seasonId={s.id} a={pilot(survey.next[0])} b={pilot(survey.next[1])} />
                <p className="faceoff-note">
                  {survey.picks < minPicks
                    ? minPicks - survey.picks + ' more ' + (minPicks - survey.picks === 1 ? 'pick' : 'picks') + ' until your suggested ratings appear.'
                    : <>Your suggested ratings are ready <a href="#your-ratings">below</a>. More picks sharpen them, up to {maxPicks}.</>}
                </p>
              </>
            ) : (
              <p className="faceoff-note">
                You’ve made your picks. If more pilots sign up, a few more head-to-heads will appear here so you can place them.
              </p>
            )}
          </Panel>

          {ready && (
            <section id="your-ratings">
            <Panel
              framed
              title={<>Your ratings<small>{submitted} of {pilots.length} submitted</small></>}
            >
              <p className="muted">
                {submitted === 0
                  ? 'Not submitted yet. Each rating starts at your suggestion: change any you disagree with, then submit. Nothing counts until you do.'
                  : (unanswered ? unanswered + (unanswered === 1 ? ' pilot has' : ' pilots have') + ' no submitted rating yet, such as a new sign-up.' : '')}
              </p>
              <Command s={s} command="rateSalaries" label={submitted ? 'Save ratings' : 'Submit ratings'} weight="primary">
                {/* Keyed by what the ratings start at, so after saving it starts afresh from what was saved */}
                <RatingTuner key={rows.map((r) => r.start).join()} rows={rows} />
              </Command>
            </Panel>
            </section>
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
