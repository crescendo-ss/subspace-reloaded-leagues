'use client';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { CommandForm } from './interactive';
import { Icon } from './symbols';

export type TunerRow = {
  id: number;
  name: string;
  profile: string;
  // What the rater's head-to-heads suggest, if they have one for this pilot
  suggested?: number;
  // What the select starts at: their saved answer, else the suggestion, else nothing ('' or 'unsure' or a number)
  start: string;
  saved: boolean;
};

const steps = Array.from({ length: 21 }, (_, i) => i / 2);
const at = (n: number) => (n * 10) + '%';

// Each pilot's rating beside its suggestion. A track from 0 to 10 marks the suggestion with a ring and the
// rating with a dot, joined by a line: green when the rater has raised a pilot above the suggestion, red when
// they have lowered them. Clicking or dragging along the track sets the rating, in halves, as the select does.
export function RatingTuner({ rows, seasonId, revision, label }: { rows: TunerRow[]; seasonId: string; revision: number; label: string }) {
  const [values, setValues] = useState(() => new Map(rows.map((r) => [r.id, r.start])));
  const set = (id: number, value: string) => setValues((current) => (current.get(id) === value ? current : new Map(current).set(id, value)));
  // The row being dragged along its track
  const dragging = useRef<number | null>(null);
  const fromPointer = (id: number, e: PointerEvent<HTMLSpanElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const n = Math.round(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * 20) / 2;
    set(id, String(n));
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
        <span className="num">Suggested</span>
        <span>Your salary</span>
        <span className="num">Adjustment</span>
      </div>
      <ol className="tuner-rows">
        {rows.map((r) => {
          const value = values.get(r.id) ?? '';
          const n = value === '' || value === 'unsure' ? null : Number(value);
          const d = n !== null && r.suggested !== undefined ? n - r.suggested : null;
          if (r.suggested !== undefined) rank++;
          return (
            <li key={r.id} className={[value !== r.start && 'moved', d && (d > 0 ? 'up' : 'down'), value === '' && 'missing'].filter(Boolean).join(' ') || undefined}>
              <span className="tuner-rank">{r.suggested !== undefined ? rank : ''}</span>
              <a className="tuner-name" href={r.profile} target="_blank" rel="noreferrer" title={'View ' + r.name + '’s player profile (opens in a new tab)'}>
                {r.name} <Icon name="external" />
              </a>
              {/* The select is the control for keyboards and screen readers; the track is a quicker one for a pointer */}
              <span
                className="tuner-track"
                aria-hidden="true"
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
              <span className="num tuner-suggested">{r.suggested ?? '–'}</span>
              <select
                name={'pilot-' + r.id}
                value={value}
                required
                // The browser's own "Please select an item in the list" says nothing about what is missing
                ref={(el) => el?.setCustomValidity(value === '' ? 'Give ' + r.name + ' a salary, or choose Not sure.' : '')}
                aria-label={'Salary for ' + r.name + (r.suggested !== undefined ? ', suggested ' + r.suggested : '')}
                onChange={(e) => set(r.id, e.target.value)}
              >
                <option value="">–</option>
                <option value="unsure">Not sure</option>
                {steps.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <span className="num tuner-change">
                {value === '' ? (
                  <span className="tuner-missing tuner-flag" role="img" aria-label="Missing" title="Missing"><Icon name="warning" /></span>
                ) : value === 'unsure' ? (
                  <span className="muted">Not counted</span>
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
