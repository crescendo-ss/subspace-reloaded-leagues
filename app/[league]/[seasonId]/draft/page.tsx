import Link from 'next/link';
import { Icon } from '@/components/symbols';
import { seasonMetadata, seasonName } from '@/app/seo';
import { loadLeaguePage, type LeaguePage } from '@/app/data';
import { Command, Disclosure, Panel, Setting, SignInPrompt, signInHref } from '@/components/league';
import { CheckInTime, Deadline, LiveRevision } from '@/components/interactive';
import { methodOf } from '@/src/formation';
import { rated } from '@/src/draft';
import { DraftBoard } from '@/components/draft-room';
import { SeasonBreadcrumbs } from '@/components/breadcrumbs';
import { SurveyPrompt } from '@/components/survey-prompt';
import { provisionalSalaries, surveyProgress } from '@/src/service';
import { surveyOpen } from '@/src/salary-survey';
export const generateMetadata = (props: LeaguePage) =>
  seasonMetadata(props, 'draft', ({ season: s }) => s.draft ? 'Live draft' : s.draftFinished ? 'Draft results' : 'Draft room', ({ season: s }) => {
    const name = seasonName(s);
    if (s.draft) return 'Follow the live ' + name + ' draft in Subspace Reloaded. See picks by round and the squad rosters as they form.';
    if (s.draftFinished || s.picks.length) return 'See draft picks, salaries, and squad rosters for ' + name + ' in Subspace Reloaded.';
    return 'Find the draft schedule, captains, and rules for ' + name + ' in Subspace Reloaded.';
  });
export default async function DraftPage(props: LeaguePage) {
  const { season: s, actor, demo } = await loadLeaguePage(props, 'draft');
  const captain = s.squads.find((t) => t.captain === actor?.id);
  // A signed-up pilot gets the salary survey as a card; anyone else, operators included, keeps the plain link
  const survey = await surveyProgress(actor, s.id);
  // Until operators lock salaries in, the pool shows provisional ones, marked as not final
  const provisional = rated(s) ? await provisionalSalaries(s) : null;
  const earlier = provisional && [...new Set(Object.values(provisional).flatMap((p) => (p.from ? [p.from] : [])))];
  // A finished draft leads with its results; the sign-in and status lines are for a draft still to run
  const complete = !!s.draftFinished && !s.draft && s.squads.length > 0;
  const method = methodOf(s);
  const unpicked = Object.keys(s.players).filter((id) => !s.squads.some((t) => t.roster.includes(Number(id)))).length;
  // The rules this draft runs under, as sentences
  const rules = [
    method.draft?.format === 'auction' && 'Each squad has ' + (s.formation.credits ?? 100) + ' credits.',
    s.formation.squadSize && 'Squads fill to ' + s.formation.squadSize + ' pilots.',
    rated(s) && s.formation.cap && 'A squad’s first ' + s.formation.cap.picks + ' picks may total at most ' + s.formation.cap.salary + ' salary.',
    s.formation.clock && 'A squad has ' + s.formation.clock + ' seconds to pick.',
  ].filter(Boolean) as string[];
  const pool = { squads: s.squads, players: s.players, salaries: s.salaries, picks: s.picks, draft: s.draft, formation: s.formation };
  return (
    <>
      <SeasonBreadcrumbs season={s} items={[['Draft room', s.base + '/draft']]} />
      <header className="page-head">
        <h1>Draft room</h1>
        <p>
          {complete
            ? (s.picks.length ? s.picks.length + ' picks · ' : '') + 'Draft complete'
            : s.draft
              ? 'Draft in progress'
              : s.draftFinished
                ? 'Draft complete · Official rosters are awaiting import'
                : 'The live draft has not started'}
        </p>
        {s.draftAt && !s.over && !s.draft && !s.draftFinished && !s.matches.length && (
          <p className="draft-date"><strong>Draft starts</strong> <Deadline iso={s.draftAt} expired="Waiting for the draft to open" /></p>
        )}
      </header>
      {survey && <SurveyPrompt href={s.base + '/salaries'} progress={survey} card />}
      <div className="draft-room-links">
        <Link className="arrow-link" href={s.base + '/mock'}>Try a mock draft <Icon name="arrow" /></Link>
        {!survey && surveyOpen(s) && (
          <Link className="arrow-link" href={s.base + '/salaries'}>Salary survey <Icon name="arrow" /></Link>
        )}
        {!actor && s.draft && (
          <Link className="arrow-link" href={signInHref(demo, s.base + '/draft')}>Captain sign in <Icon name="arrow" /></Link>
        )}
      </div>
      {!actor && !complete && !s.draft && (
        <SignInPrompt demo={demo} next={s.base + '/draft'} title="Sign in before the draft starts">
          Captains pick for their squads from this page once signed in. Everyone else can watch the draft here
          without signing in.
        </SignInPrompt>
      )}
      {actor?.operator && !s.matches.length && !s.draft && (
        <Panel framed title="Draft administration">
          {!s.over && !s.draftFinished && method.draft && (
            <Setting name="Draft date" note="Signed-up pilots get a notification with the time and countdown. Open the draft here when you’re ready.">
              <Command s={s} command="setDraftDate" label="Save draft date">
                <CheckInTime iso={s.draftAt} label="Draft starts" />
              </Command>
              {s.draftAt && <Command s={s} command="setDraftDate" fields={{ opensAt: '' }} label="Clear draft date" weight="quiet" />}
            </Setting>
          )}
          {!s.draftFinished && (
            <Setting name="Squads and salaries" note={'Appoint the captains' + (rated(s) ? ' and set each pilot’s salary' : '') + ' before the draft opens. The draft’s rules are set there too.'}>
              <Link className="arrow-link" href={s.base + '/manage'}>Manage season <Icon name="arrow" /></Link>
            </Setting>
          )}
          {!s.draftFinished && s.squads.length >= 2 && method.draft && (
            <Setting name="Open the live draft" note={method.label + ': ' + method.summary.toLowerCase() + '. ' + rules.join(' ')}>
              {rated(s) && !s.salariesFinal ? (
                <p className="muted">Lock in salaries on <Link href={s.base + '/manage'}>Manage season</Link> before opening the draft.</p>
              ) : (
                <Command s={s} command="draft" label="Open live draft" weight="primary" />
              )}
            </Setting>
          )}
          {!s.draftFinished && !method.draft && (
            <Setting name="No draft this season" note={'This season forms its squads another way: ' + method.label.toLowerCase() + '. Change that under Manage season to run a draft.'}>
              <Link className="arrow-link" href={s.base + '/manage'}>Manage season <Icon name="arrow" /></Link>
            </Setting>
          )}
          {s.draftFinished && s.draftReopenable && (
            <>
              {unpicked > 0 && (
                <Setting name="Reopen the draft" note={unpicked + (unpicked === 1 ? ' pilot was' : ' pilots were') + ' not picked. The draft carries on from the turn it had reached.'}>
                  <Command s={s} command="reopenDraft" label="Reopen draft" />
                </Setting>
              )}
              {s.picks.length > 0 && (
                <Setting name="Take back the last pick" note="Reopens the draft at that pick, with the pilot back in the pool.">
                  <Command s={s} command="undoPick" label="Undo last pick" />
                </Setting>
              )}
            </>
          )}
          {!s.squads.length && (
            <Setting name="Import a completed draft" note="For a draft held elsewhere: paste its export to create the squads with their picks. The format is in the README.">
              <Command s={s} command="importRosters" label="Import completed draft">
                <label className="wide">
                  Draft export (JSON)
                  <textarea name="data" rows={6} required placeholder={'{"players":[…],"squads":[…]}'} />
                </label>
              </Command>
            </Setting>
          )}
        </Panel>
      )}
      {s.draft && <LiveRevision season={s.id} revision={s.revision} />}
      {provisional && (
        <p className="salary-pending">
          <b>Salaries aren’t final.</b>{' '}
          {earlier?.length ? 'Dimmed salaries are from ' + earlier.join(' and ') + '. ' : Object.keys(provisional).length ? 'Dimmed salaries are provisional. ' : ''}
          {Object.keys(provisional).length < Object.keys(s.players).length && <><span className="pilot-salary provisional unknown">?</span> marks a pilot without one yet. </>}
          The operators lock salaries in before the draft
          {surveyOpen(s) ? <>, with help from the <Link href={s.base + '/salaries'}>salary survey</Link>.</> : '.'}
        </p>
      )}
      <DraftBoard
        pool={pool}
        draftOrder={s.draftOrder}
        draftRoundOrders={s.draftRoundOrders}
        captain={captain?.id}
        operator={!!actor?.operator}
        now={Date.now()}
        live={{ id: s.id, revision: s.revision }}
        finished={!!s.draftFinished}
        summary={!complete}
        links={{ squads: s.base + '/squads/', pilots: '/' + s.leagueSlug + '/pilots/' }}
        provisional={provisional}
      />
      {actor?.operator && !s.matches.length && s.draft && (
        <Disclosure title="Draft administration">
          <Setting name="Take back the last pick" note="The pilot returns to the pool and the turn comes round again.">
            {s.picks.length > 0 && !s.draft.lot ? <Command s={s} command="undoPick" label="Undo last pick" /> : <p className="muted">{s.draft.lot ? 'Finish the pilot on the block first.' : 'No picks yet.'}</p>}
          </Setting>
          <Setting name="Finish the live draft" note="Ends the draft where it stands. Pilots not yet picked stay unassigned. It can be reopened until the schedule is generated.">
            <Command s={s} command="endDraft" label="Finish live draft" weight="danger" />
          </Setting>
        </Disclosure>
      )}
    </>
  );
}
