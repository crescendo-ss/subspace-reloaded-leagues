import { rubric, suggestHigh, suggestLow } from '@/src/salary-survey';

// The rating guidelines as one 0–10 bar, the same scale as each pilot's track below it: a segment per band at
// its true width, brighter as the rating rises. What each band means sits under the bar in even columns, each
// marked with its segment's shade, so a narrow band such as 9–10 still has room to say what it is. A bracket
// over the bar marks the range the head-to-heads suggest within.
const level = (i: number) => ({ ['--level' as string]: (i + 1) / rubric.length });
export function RatingGuide() {
  return (
    <figure className="guide" aria-label="Rating guidelines from 0 to 10">
      <div className="guide-scale" aria-hidden="true">
        <div className="guide-suggest" style={{ left: suggestLow * 10 + '%', width: (suggestHigh - suggestLow) * 10 + '%' }}>
          <span>Suggestions fall from {suggestLow} to {suggestHigh}</span>
        </div>
        <div className="guide-bars">
          {rubric.map((band, i) => (
            <span key={band.label} style={{ flexGrow: band.high - band.low, ...level(i) }} />
          ))}
        </div>
        <div className="guide-ticks">
          {[0, 3, 5, 7, 9, 10].map((n) => (
            <i key={n} style={{ left: n * 10 + '%' }}>{n}</i>
          ))}
        </div>
      </div>
      <ol className="guide-bands">
        {rubric.map((band, i) => (
          <li key={band.label} style={level(i)}>
            <span className="guide-range">{band.low}–{band.high}</span>
            <strong>{band.label}</strong>
            <p>{band.text}</p>
          </li>
        ))}
      </ol>
    </figure>
  );
}
