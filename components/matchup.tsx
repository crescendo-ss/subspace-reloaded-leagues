'use client';
import { startTransition, useActionState } from 'react';
import { submitCommand } from '@/app/actions';

type Pilot = { id: number; name: string; profile: string };

// One head-to-head: two pilots and "can't say". A press records the pick and the page brings the next pair.
export function Matchup({ seasonId, a, b }: { seasonId: string; a: Pilot; b: Pilot }) {
  const [result, action, pending] = useActionState(submitCommand.bind(null, 'pickMatchup', seasonId, 0), { message: '' });
  return (
    <form
      className="matchup"
      action={action}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        startTransition(() => action(data));
      }}
    >
      <input type="hidden" name="a" value={a.id} />
      <input type="hidden" name="b" value={b.id} />
      <p className="matchup-question">Who would you rather have on your squad?</p>
      <div className="matchup-choices">
        {[a, b].map((pilot, i) => (
          <div key={pilot.id} className="matchup-choice">
            <button name="pick" value={pilot.id} disabled={pending} className="matchup-pilot">
              {pilot.name}
            </button>
            <a href={pilot.profile} target="_blank" rel="noreferrer">Reloaded profile</a>
            {i === 0 && <span className="matchup-or" aria-hidden="true">or</span>}
          </div>
        ))}
      </div>
      <button name="pick" value="skip" disabled={pending} className="quiet">Can’t say</button>
      {result.error && <p role="status" className="notice error">{result.message}</p>}
    </form>
  );
}
