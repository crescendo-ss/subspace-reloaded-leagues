'use client';
import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { submitCommand } from '@/app/actions';
import { Icon } from './symbols';

type Pilot = { id: number; name: string; profile: string };

// The picks so far as a strip of cells: the ones every rater makes, a mark, then the optional ones.
// The cell just filled lights briefly, so the strip answers each pick.
export function PickMeter({ picks, min, max }: { picks: number; min: number; max: number }) {
  const total = Math.max(max, picks);
  return (
    <div className="pick-meter" role="img" aria-label={picks + ' picks made; ' + min + ' needed, up to ' + max}>
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={(i < picks ? 'on' : '') + (i === picks - 1 ? ' latest' : '') + (i >= min ? ' extra' : '') + (i === min ? ' gate' : '')}
        />
      ))}
    </div>
  );
}

// One head-to-head. A pick lights the chosen pilot and dims the other while it is saved; the page then brings
// the next pair, which slides in (the component is keyed by its pair). ← and → pick, ↓ is "can't say".
export function Matchup({ seasonId, a, b }: { seasonId: string; a: Pilot; b: Pilot }) {
  const [result, action, pending] = useActionState(submitCommand.bind(null, 'pickMatchup', seasonId, 0), { message: '' });
  const [chosen, setChosen] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  // A refused pick lets go of the choice, so another can be made
  useEffect(() => {
    if (result.error) setChosen(null);
  }, [result]);
  useEffect(() => {
    const keys: Record<string, string> = { ArrowLeft: String(a.id), ArrowRight: String(b.id), ArrowDown: 'skip' };
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (!keys[e.key] || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || target.closest('input, select, textarea, [contenteditable]')) return;
      const button = form.current?.querySelector<HTMLButtonElement>('button[value="' + keys[e.key] + '"]');
      if (!button || button.disabled) return;
      e.preventDefault();
      form.current!.requestSubmit(button);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [a.id, b.id]);
  const busy = pending || chosen !== null;
  return (
    <form
      ref={form}
      className={'faceoff' + (chosen ? ' decided' : '')}
      data-chosen={chosen ?? undefined}
      action={action}
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        setChosen(submitter?.value ?? null);
        const data = new FormData(e.currentTarget, submitter);
        // A beat for the choice to show before the next pair replaces it (none when motion is reduced)
        const beat = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220;
        setTimeout(() => startTransition(() => action(data)), beat);
      }}
    >
      <input type="hidden" name="a" value={a.id} />
      <input type="hidden" name="b" value={b.id} />
      <h3 className="faceoff-question">Who would you rather have on your squad?</h3>
      <div className="faceoff-pair">
        {[a, b].map((pilot, i) => {
          const state = chosen === null || chosen === 'skip' ? '' : chosen === String(pilot.id) ? ' chosen' : ' passed';
          return (
            <div key={pilot.id} className={'faceoff-side ' + (i === 0 ? 'left' : 'right') + state}>
              <button name="pick" value={pilot.id} disabled={busy} aria-keyshortcuts={i === 0 ? 'ArrowLeft' : 'ArrowRight'}>
                <span className="faceoff-name">{pilot.name}</span>
              </button>
              <a href={pilot.profile} target="_blank" rel="noreferrer" aria-label={'View ' + pilot.name + '’s player profile (opens in a new tab)'}>
                View player profile <Icon name="external" />
              </a>
            </div>
          );
        })}
        <span className="faceoff-vs" aria-hidden="true">vs</span>
      </div>
      <button name="pick" value="skip" disabled={busy} className={'faceoff-skip' + (chosen === 'skip' ? ' chosen' : '')} aria-keyshortcuts="ArrowDown" title="Skip this pair if you can’t pick between them (↓ key)">
        Can’t decide <ThinkingFace />
      </button>
      {result.error && <p role="status" className="notice error">{result.message}</p>}
    </form>
  );
}

// A thinking face, drawn here so it looks the same everywhere: one brow raised, mouth set aside
function ThinkingFace() {
  return (
    <svg className="thinking-face" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="10" className="face" />
      <path d="M7.4 7.6c1-1 2.4-1.3 3.6-.8" className="feature" />
      <path d="M13.6 8.2h3.2" className="feature" />
      <ellipse cx="9.2" cy="10.7" rx="1.1" ry="1.4" className="eye" />
      <ellipse cx="15.2" cy="10.7" rx="1.1" ry="1.4" className="eye" />
      <path d="M9.8 16.2l4.8-1" className="feature" />
    </svg>
  );
}
