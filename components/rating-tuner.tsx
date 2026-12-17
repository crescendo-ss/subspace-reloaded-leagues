'use client';
import { useState } from 'react';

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
// rating with a dot, joined by a line, and both the track and the change follow the select as it moves,
// so a rater sees how far they have moved a pilot before they save.
export function RatingTuner({ rows }: { rows: TunerRow[] }) {
  const [values, setValues] = useState(() => new Map(rows.map((r) => [r.id, r.start])));
  // Raised when every select is set at once, so they remount at their new values
  const [round, setRound] = useState(0);
  const edited = rows.filter((r) => values.get(r.id) !== r.start || !r.saved).length;
  const off = rows.filter((r) => r.suggested !== undefined && values.get(r.id) !== String(r.suggested));
  let rank = 0;
  return (
    <div className="tuner">
      {off.length > 0 && (
        <div className="tuner-tools">
          <span>{off.length === 1 ? 'One rating differs' : off.length + ' ratings differ'} from your suggestions.</span>
          <button
            type="button"
            className="quiet"
            onClick={() => {
              setValues(new Map(rows.map((r) => [r.id, r.suggested !== undefined ? String(r.suggested) : values.get(r.id) ?? ''])));
              setRound(round + 1);
            }}
          >
            Use my suggestions
          </button>
        </div>
      )}
      <div className="tuner-head" aria-hidden="true">
        <span />
        <span>Pilot</span>
        <span className="tuner-scale"><i>0</i><i>4</i><i>10</i></span>
        <span className="num">Suggested</span>
        <span>Your rating</span>
        <span className="num">Change</span>
      </div>
      <ol className="tuner-rows">
        {rows.map((r) => {
          const value = values.get(r.id) ?? '';
          const n = value === '' || value === 'unsure' ? null : Number(value);
          const d = n !== null && r.suggested !== undefined ? n - r.suggested : null;
          if (r.suggested !== undefined) rank++;
          return (
            <li key={r.id} className={value !== r.start ? 'moved' : undefined}>
              <span className="tuner-rank">{r.suggested !== undefined ? rank : ''}</span>
              <a className="tuner-name" href={r.profile} target="_blank" rel="noreferrer">{r.name}</a>
              <span className="tuner-track" aria-hidden="true">
                {r.suggested !== undefined && n !== null && (
                  <b className={'tuner-gap' + (d! > 0 ? ' up' : d! < 0 ? ' down' : '')} style={{ left: at(Math.min(n, r.suggested)), width: at(Math.abs(d!)) }} />
                )}
                {r.suggested !== undefined && <i className="tuner-hint" style={{ left: at(r.suggested) }} />}
                {n !== null && <i className="tuner-dot" style={{ left: at(n) }} />}
              </span>
              <span className="num tuner-suggested">{r.suggested ?? '–'}</span>
              <select
                key={r.start + ':' + round}
                name={'pilot-' + r.id}
                defaultValue={value}
                aria-label={'Rating for ' + r.name + (r.suggested !== undefined ? ', suggested ' + r.suggested : '')}
                onChange={(e) => setValues(new Map(values).set(r.id, e.target.value))}
              >
                <option value="">–</option>
                <option value="unsure">Don’t know</option>
                {steps.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <span className="num tuner-change">
                {value === '' ? (
                  <span className="muted">No rating</span>
                ) : value === 'unsure' ? (
                  <span className="muted">Don’t know</span>
                ) : d === null ? (
                  <span className="muted">Your own</span>
                ) : d === 0 ? (
                  <span className="muted">As suggested</span>
                ) : (
                  <b className={d > 0 ? 'up' : 'down'}>{(d > 0 ? '▲ ' : '▼ ') + Math.abs(d)}</b>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      {edited > 0 && <p className="tuner-pending" role="status">{edited === 1 ? 'One rating is' : edited + ' ratings are'} not saved yet.</p>}
    </div>
  );
}
