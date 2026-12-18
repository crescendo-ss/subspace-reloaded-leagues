'use client';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { CommandForm } from './interactive';
import { Icon } from './symbols';

export type TunerRow = {
  id: number;
  name: string;
  profile: string;
  // What the rater's head-to-heads suggest, if they have one for this pilot
  suggested?: number;
  // What the slider starts at: their saved answer, else the suggestion, else nothing ('' or a number)
  start: string;
  saved: boolean;
};

const at = (n: number) => (n * 10) + '%';
const clamp = (n: number) => Math.min(10, Math.max(0, Math.round(n * 4) / 4));

// Each pilot's rating beside its suggestion. A track from 0 to 10 marks the suggestion with a ring and the
// rating with a dot, joined by a line: green when the rater has raised a pilot above the suggestion, red when
// they have lowered them. The track is the control: click or drag along it, or focus it and use the arrow keys,
// to set the salary in quarters. Every pilot needs one: the survey drops outliers, so a guess does no harm.
export function RatingTuner({ rows, seasonId, revision, label }: { rows: TunerRow[]; seasonId: string; revision: number; label: string }) {
  const [values, setValues] = useState(() => new Map(rows.map((r) => [r.id, r.start])));
  // The page refreshes underneath an open survey: when someone signs up or withdraws, and after a save. What
  // the rater has changed stays as they left it. A pilot they haven't touched follows the page, so a save shows
  // what was saved; a newcomer is added with their start, and one who withdrew is dropped.
  const [shown, setShown] = useState(rows);
  if (shown !== rows) {
    setShown(rows);
    setValues((current) => {
      const before = new Map(shown.map((r) => [r.id, r.start]));
      return new Map(
        rows.map((r) => {
          const mine = current.get(r.id);
          return [r.id, mine === undefined || mine === before.get(r.id) ? r.start : mine];
        }),
      );
    });
  }
  const set = (id: number, value: string) => setValues((current) => (current.get(id) === value ? current : new Map(current).set(id, value)));
  // The row being dragged along its track
  const dragging = useRef<number | null>(null);
  const fromPointer = (id: number, e: PointerEvent<HTMLSpanElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    set(id, String(clamp(((e.clientX - box.left) / box.width) * 10)));
  };
  // The keys a slider answers to: a quarter at a time, a whole point with Page Up and Down, or either end.
  // A pilot without a salary yet starts from their suggestion, else the middle.
  const fromKey = (r: TunerRow, e: KeyboardEvent<HTMLSpanElement>) => {
    const by: Record<string, number> = { ArrowRight: 0.25, ArrowUp: 0.25, ArrowLeft: -0.25, ArrowDown: -0.25, PageUp: 1, PageDown: -1 };
    if (!(e.key in by) && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    // From the latest value, so presses quicker than a render, or a held key, each count
    setValues((current) => {
      const value = current.get(r.id) ?? '';
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? 10 : value === '' ? (r.suggested ?? 5) : Number(value) + by[e.key];
      const text = String(clamp(next));
      return text === value ? current : new Map(current).set(r.id, text);
    });
  };
  // Unsaved: changed since the page gave it, or a starting suggestion never submitted. A pilot left blank
  // (no suggestion, nothing chosen) has nothing to save.
  const edited = rows.filter((r) => {
    const value = values.get(r.id) ?? '';
    return value !== r.start || (!r.saved && value !== '');
  }).length;
  // Leaving with ratings not saved asks first: closing or reloading the tab through the browser's own prompt,
  // and a link to another page on the site through a confirmation. Links that open a new tab, or stay on this
  // page, go ahead.
  useEffect(() => {
    if (!edited) return;
    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (link.target === '_blank' || link.hasAttribute('download')) return;
      const to = new URL(link.href, location.href);
      if (to.origin === location.origin && to.pathname === location.pathname && to.search === location.search) return;
      const message = (edited === 1 ? 'One salary is' : edited + ' salaries are') + ' not saved. Leave this page anyway?';
      if (!window.confirm(message)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('beforeunload', onUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [edited]);
  // Pilots still without a salary: saving waits for every one, a new sign-up included
  const missing = rows.filter((r) => (values.get(r.id) ?? '') === '').length;
  const off = rows.filter((r) => r.suggested !== undefined && values.get(r.id) !== String(r.suggested));
  let rank = 0;
  return (
    <CommandForm
      seasonId={seasonId}
      revision={revision}
      command="rateSalaries"
      label={label}
      weight="primary"
      footer={
        <>
          {off.length > 0 && (
            <button
              type="button"
              className="quiet tuner-reset"
              onClick={() => setValues(new Map(rows.map((r) => [r.id, r.suggested !== undefined ? String(r.suggested) : values.get(r.id) ?? ''])))}
            >
              Reset to suggested salaries <small>{off.length} {off.length === 1 ? 'differs' : 'differ'}</small>
            </button>
          )}
          {/* Beside the button it is about */}
          <span className={'tuner-status ' + (missing ? 'tuner-missing' : edited ? 'tuner-pending' : 'muted')} role="status">
            {missing
              ? (missing === 1 ? 'One pilot needs' : missing + ' pilots need') + ' a salary before you can save'
              : edited ? (edited === 1 ? 'One salary' : edited + ' salaries') + ' not saved yet' : 'All salaries saved'}
          </span>
        </>
      }
    >
    <div className="tuner">
      <div className="tuner-head" aria-hidden="true">
        <span />
        <span>Pilot</span>
        <span className="tuner-scale"><i>0</i><i>4</i><i>10</i></span>
        <span className="tuner-col">Suggested</span>
        <span className="tuner-col">Your estimate</span>
        <span className="tuner-col">Adjustment</span>
      </div>
      <ol className="tuner-rows">
        {rows.map((r) => {
          const value = values.get(r.id) ?? '';
          const n = value === '' ? null : Number(value);
          const d = n !== null && r.suggested !== undefined ? n - r.suggested : null;
          if (r.suggested !== undefined) rank++;
          return (
            <li key={r.id} className={[value !== r.start && 'moved', d && (d > 0 ? 'up' : 'down'), value === '' && 'missing'].filter(Boolean).join(' ') || undefined}>
              <span className="tuner-rank">{r.suggested !== undefined ? rank : ''}</span>
              <a className="tuner-name" href={r.profile} target="_blank" rel="noreferrer" title={'View ' + r.name + '’s player profile (opens in a new tab)'}>
                {r.name} <Icon name="external" />
              </a>
              <span
                className="tuner-track"
                role="slider"
                tabIndex={0}
                aria-label={'Your salary estimate for ' + r.name}
                aria-valuemin={0}
                aria-valuemax={10}
                aria-valuenow={n ?? undefined}
                aria-valuetext={
                  (n !== null ? String(n) : 'No salary yet') + (r.suggested !== undefined ? ', suggested ' + r.suggested : '')
                }
                onKeyDown={(e) => fromKey(r, e)}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  dragging.current = r.id;
                  fromPointer(r.id, e);
                }}
                onPointerMove={(e) => dragging.current === r.id && fromPointer(r.id, e)}
                onPointerUp={() => (dragging.current = null)}
                onPointerCancel={() => (dragging.current = null)}
              >
                {r.suggested !== undefined && n !== null && (
                  <b className={'tuner-gap' + (d! > 0 ? ' up' : d! < 0 ? ' down' : '')} style={{ left: at(Math.min(n, r.suggested)), width: at(Math.abs(d!)) }} />
                )}
                {r.suggested !== undefined && <i className="tuner-hint" style={{ left: at(r.suggested) }} />}
                {n !== null && <i className="tuner-dot" style={{ left: at(n) }} />}
              </span>
              <span className="tuner-col tuner-suggested">{r.suggested ?? '–'}</span>
              <span className="tuner-col tuner-pick">
                <input type="hidden" name={'pilot-' + r.id} value={value} />
                <output className={'tuner-value' + (n === null ? ' empty' : '')}>{n ?? '–'}</output>
              </span>
              <span className="tuner-col tuner-change">
                {value === '' ? (
                  <span className="tuner-missing tuner-flag" role="img" aria-label="Missing" title="Missing"><Icon name="warning" /></span>
                ) : d === null ? (
                  <span className="muted">Your own</span>
                ) : d === 0 ? (
                  <span className="muted" aria-label="As suggested">–</span>
                ) : (
                  <b className={d > 0 ? 'up' : 'down'}>{(d > 0 ? '▲ ' : '▼ ') + Math.abs(d)}</b>
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
    </CommandForm>
  );
}
