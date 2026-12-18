'use client';
import { startTransition, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  available,
  auctionOpeningBid,
  blocked,
  remainingBudget,
  rosterSalary,
  placesLeft,
  turnSquad,
  rated,
  spendable,
  type DraftPool,
  type DraftMove,
  type Pick as DraftPick,
} from '@/src/draft';
import Link from 'next/link';
import { CommandForm } from './interactive';
import { Icon } from './symbols';
import { submitCommand } from '@/app/actions';

type Live = { id: string; revision: number };
type Action = (action: DraftMove, player: number, amount: number) => void;
function DraftAction({
  action,
  label,
  ariaLabel,
  player,
  minimum,
  limit,
  amount,
  live,
  onMove,
  weight = 'default',
  extra,
}: {
  action: DraftMove;
  label: string;
  ariaLabel?: string;
  player?: number;
  minimum?: number;
  limit?: number;
  amount?: number;
  live?: Live;
  onMove?: Action;
  weight?: 'primary' | 'default' | 'quiet';
  // Sent with a live move: the turn it is meant for, and the squad an operator is acting for
  extra?: Record<string, string>;
}) {
  const fields: Record<string, string> = { player: String(player ?? 0), ...extra };
  if (amount !== undefined) fields.amount = String(amount);
  const bid =
    minimum === undefined ? null : (
      <label>
        Bid <input type="number" name="amount" min={minimum} max={limit} defaultValue={minimum} required />
      </label>
    );
  if (live)
    return (
      <CommandForm seasonId={live.id} revision={live.revision} command={action} label={label} ariaLabel={ariaLabel} fields={fields} weight={weight}>
        {bid}
      </CommandForm>
    );
  return (
    <form
      className="form-grid"
      onSubmit={(e) => {
        e.preventDefault();
        onMove!(action, player ?? 0, amount ?? Number(new FormData(e.currentTarget).get('amount')));
      }}
    >
      {bid}
      <button className={weight === 'default' ? undefined : weight} aria-label={ariaLabel}>{label}</button>
    </form>
  );
}

// Colours here only tell the board's columns apart: each follows a squad's place in the draft order
// and is not used as the squad's identity anywhere else.
const hue = (pool: DraftPool, id: string) => pool.squads.findIndex((t) => t.id === id) % 8;
function SquadName({ pool, id }: { pool: DraftPool; id: string }) {
  return (
    <span className="squad-chip" data-hue={hue(pool, id)}>
      {pool.squads.find((t) => t.id === id)?.name}
    </span>
  );
}

type Cell =
  | { state: 'made'; n?: number; pick: DraftPick }
  | { state: 'clock' | 'open'; n: number }
  | { state: 'skipped' }
  | null;
// The picks to show. A finished draft without a pick history still has its outcome: who ended up on which squad.
function draftPicks(pool: DraftPool) {
  const recorded = pool.picks.length > 0 || !!pool.draft;
  const made: { state: 'made'; n?: number; pick: DraftPick }[] = recorded
    ? pool.picks.map((pick, i) => ({ state: 'made', n: i + 1, pick }))
    : pool.squads.flatMap((t) =>
        t.roster
          .filter((id) => id !== t.captain)
          .map((player) => ({ state: 'made', pick: { squad: t.id, player, salary: pool.salaries[player] } })),
      );
  return { recorded, made };
}
// On a phone the board is too wide to read, so one squad's picks and totals are shown at a time
function SquadPicks({ pool, initial }: { pool: DraftPool; initial?: string }) {
  const [focus, setFocus] = useState<string>();
  const d = pool.draft;
  const squad = pool.squads.find((t) => t.id === (focus ?? initial)) ?? pool.squads[0];
  if (!squad) return null;
  const { recorded, made } = draftPicks(pool);
  const mine = made.filter((cell) => cell.pick.squad === squad.id);
  const sum = (key: 'salary' | 'price', picks = mine) => picks.reduce((n, cell) => n + (cell.pick[key] ?? 0), 0);
  const auction = d ? d.format === 'auction' : pool.picks.some((p) => p.price !== undefined);
  // The league's own draft rules decide which figures there are to show
  const salaries = rated(pool),
    cap = salaries ? pool.formation?.cap : null;
  return (
    <div className="squad-picks" data-hue={hue(pool, squad.id)}>
      <label>
        Squad
        <select value={squad.id} onChange={(e) => setFocus(e.target.value)}>
          {pool.squads.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <p className="muted">Captain: {pool.players[squad.captain]}</p>
      <ol>
        {mine.map((cell, i) => (
          <li key={i}>
            <b>{cell.n ?? i + 1}</b>
            <span className="cell-name">{pool.players[cell.pick.player]}</span>
            <span>
              {cell.pick.turn !== undefined && 'Round ' + (Math.floor(cell.pick.turn / pool.squads.length) + 1) + ' · '}
              {salaries && (Number.isFinite(cell.pick.salary) ? 'Sal ' + cell.pick.salary : 'Unrated')}
              {cell.pick.price !== undefined && (salaries ? ' · ' : '') + cell.pick.price + ' cr'}
            </span>
          </li>
        ))}
        {d && !d.lot && d.next === squad.id && (
          <li data-state="clock">
            <b>{pool.picks.length + 1}</b>
            <span className="cell-name">Picking now</span>
          </li>
        )}
      </ol>
      {!mine.length && !(d && d.next === squad.id) && <p className="muted">No picks yet.</p>}
      <dl>
        {d?.order === 'salary' && d.format === 'regular' && (
          <div>
            <dt>Roster salary</dt>
            <dd>{rosterSalary(pool, squad.roster)}</dd>
          </div>
        )}
        {recorded && cap && (
          <div>
            <dt>First {cap.picks}</dt>
            <dd>
              {sum('salary', mine.slice(0, cap.picks))} / {cap.salary}
            </dd>
          </div>
        )}
        {salaries && (
          <div>
            <dt>Salary</dt>
            <dd>{sum('salary')}</dd>
          </div>
        )}
        {!!pool.formation?.squadSize && (
          <div>
            <dt>Pilots</dt>
            <dd>{squad.roster.length} / {pool.formation.squadSize}</dd>
          </div>
        )}
        {auction && (
          <div>
            <dt>Spent</dt>
            <dd>{sum('price')}</dd>
          </div>
        )}
        {d?.format === 'auction' && (
          <div>
            <dt>Credits</dt>
            <dd>{remainingBudget(pool, squad.id)}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}
function hasPickOrder(pool: DraftPool) {
  return (pool.draft ? pool.draft.format === 'regular' : pool.picks.length > 0) &&
    pool.picks.every((pick) => pick.turn !== undefined && pick.price === undefined);
}

// One column per squad. A regular draft has one row per round and arrows between consecutive turns;
// an auction, or a history without recorded turns, stacks each squad's picks in the order they were made.
// `links` gives the addresses squads and pilots live under, for a board that is a record and not a draft in play
type BoardLinks = { squads: string; pilots: string };
function PickBoard({ pool, links, id, draftOrder, draftRoundOrders }: {
  pool: DraftPool;
  links?: BoardLinks;
  id: string;
  draftOrder?: string;
  draftRoundOrders?: string[][];
}) {
  const d = pool.draft,
    squads = pool.squads,
    count = squads.length;
  const column = new Map(squads.map((t, i) => [t.id, i]));
  const left = available(pool).length;
  const { recorded, made } = draftPicks(pool);
  const auction = d ? d.format === 'auction' : pool.picks.some((p) => p.price !== undefined);
  const order = d?.order ?? pool.lastDraft?.order ?? draftOrder;
  const salaryOrder = !auction && order === 'salary';
  const rows: { label: string; reversed?: boolean; hint: string; cells: Cell[] }[] = [];
  if (hasPickOrder(pool)) {
    const done = d ? d.pick : Math.max(-1, ...pool.picks.map((p) => p.turn!)) + 1;
    const turns = d ? salaryOrder ? (Math.floor(d.pick / count) + 1) * count : d.pick + left : done;
    const byTurn = new Map(made.map((cell) => [cell.pick.turn!, cell]));
    const roundOrders = d?.roundOrders ?? pool.lastDraft?.roundOrders ?? draftRoundOrders;
    for (let r = 0; r * count < turns; r++) {
      const roundOrder = roundOrders?.[r];
      if (salaryOrder && !roundOrder) break;
      const upcoming = d && roundOrder
        ? roundOrder.flatMap((id, i) => {
            const turn = r * count + i;
            return turn > d.pick && placesLeft(pool, id) > 0 ? [turn] : [];
          }).slice(0, Math.max(0, left - 1))
        : undefined;
      const reversed = order
        ? order === 'snake' && r % 2 === 1
        : pool.picks.some((p) => Math.floor(p.turn! / count) === r && p.turn! % count !== column.get(p.squad));
      rows.push({
        label: 'R' + (r + 1),
        reversed: salaryOrder ? undefined : reversed,
        hint: 'Round ' + (r + 1) + ', picking ' + (salaryOrder ? 'by squad salary' : reversed ? 'right to left' : 'left to right'),
        cells: squads.map((squad, i) => {
          const slot = roundOrder ? roundOrder.indexOf(squad.id) : reversed ? count - 1 - i : i;
          if (slot < 0) return null;
          const turn = r * count + slot;
          const offset = upcoming ? upcoming.indexOf(turn) + 1 : turn - done;
          return (
            byTurn.get(turn) ??
            (d && turn === d.pick
              ? { state: 'clock', n: pool.picks.length + 1 }
              : d && offset > 0 && turn < turns
                ? { state: 'open', n: pool.picks.length + 1 + offset }
                : turn < done
                  ? { state: 'skipped' }
                  : null)
          );
        }),
      });
    }
  } else {
    const lists = squads.map((t) => made.filter((cell) => cell.pick.squad === t.id));
    const depth = Math.max(0, ...lists.map((list) => list.length));
    for (let n = 0; n < depth; n++)
      rows.push({ label: String(n + 1), hint: 'Selection ' + (n + 1), cells: lists.map((list) => list[n] ?? null) });
  }
  const sum = (picks: DraftPick[], key: 'salary' | 'price') => picks.reduce((n, p) => n + (p[key] ?? 0), 0);
  const picksOf = (id: string) => made.filter((cell) => cell.pick.squad === id).map((cell) => cell.pick);
  const salaries = rated(pool),
    cap = salaries ? pool.formation?.cap : null;
  const totals: [string, string, (id: string) => ReactNode][] = salaries ? [['Salary', 'Total salary drafted', (id) => sum(picksOf(id), 'salary')]] : [];
  if (d && salaryOrder)
    totals.push(['Roster', 'Current roster salary, including the captain', (id) => rosterSalary(pool, squads[column.get(id)!].roster)]);
  if (recorded && cap)
    totals.unshift([
      'First ' + cap.picks,
      'Salary across a squad’s first ' + cap.picks + ' picks, of ' + cap.salary + ' allowed',
      (id) => sum(picksOf(id).slice(0, cap.picks), 'salary') + ' / ' + cap.salary,
    ]);
  if (auction) totals.push(['Spent', 'Credits spent', (id) => sum(picksOf(id), 'price')]);
  if (d?.format === 'auction') totals.push(['Credits', 'Credits remaining', (id) => remainingBudget(pool, id)]);
  return (
    <div className="table-wrap" id={id} tabIndex={0} role="region" aria-label="Draft pick grid">
      <table className="pick-board" style={{ minWidth: 'calc(3.75rem + ' + count + ' * 5.25rem)' }}>
        <thead>
          <tr>
            <td />
            {squads.map((t) => (
              <th
                key={t.id}
                scope="col"
                data-hue={hue(pool, t.id)}
                data-active={d && (d.lot ? d.lot.leader === t.id : d.next === t.id) ? 'true' : undefined}
              >
                {links && t.slug ? <Link href={links.squads + t.slug}>{t.name}</Link> : t.name}
                <small>Capt. {pool.players[t.captain]}</small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.label}>
              <th scope="row" title={row.hint} aria-label={row.hint}>
                {row.label}
              </th>
              {row.cells.map((cell, i) => {
                let direction: 'left' | 'right' | 'down' | undefined;
                if (cell && row.reversed !== undefined) {
                  const adjacent = i + (row.reversed ? -1 : 1);
                  const nextRow = rows[index + 1];
                  if (row.cells[adjacent]) direction = row.reversed ? 'left' : 'right';
                  else if ((adjacent < 0 || adjacent === count) && nextRow && nextRow.reversed !== row.reversed && nextRow.cells[i])
                    direction = 'down';
                }
                return (
                  <td key={squads[i].id} data-hue={i % 8} data-state={cell?.state}>
                    {cell?.state === 'made' && (
                      <>
                        <span className="cell-meta">
                          <b>{cell.n}</b>
                          <span>
                            {salaries && (Number.isFinite(cell.pick.salary) ? 'Sal ' + cell.pick.salary : 'Unrated')}
                            {cell.pick.price !== undefined && (salaries ? ' · ' : '') + cell.pick.price + ' cr'}
                          </span>
                        </span>
                        <span className="cell-name" title={pool.players[cell.pick.player]}>
                          {links ? <Link href={links.pilots + cell.pick.player}>{pool.players[cell.pick.player]}</Link> : pool.players[cell.pick.player]}
                        </span>
                      </>
                    )}
                    {(cell?.state === 'clock' || cell?.state === 'open') && (
                      <span className="cell-meta">
                        <b>{cell.n}</b>
                      </span>
                    )}
                    {cell?.state === 'clock' && <span className="cell-name">Picking</span>}
                    {cell?.state === 'skipped' && <span className="cell-name">Skipped</span>}
                    {direction && <span className="pick-direction" data-direction={direction}><Icon name="arrow" /></span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
        <tfoot>
          {totals.map(([label, hint, value]) => (
            <tr key={label}>
              <th scope="row" title={hint} aria-label={hint}>
                {label}
              </th>
              {squads.map((t) => (
                <td key={t.id}>{value(t.id)}</td>
              ))}
            </tr>
          ))}
        </tfoot>
      </table>
    </div>
  );
}

export function DraftBoard({
  pool,
  draftOrder,
  draftRoundOrders,
  captain: own,
  operator = false,
  now,
  live,
  onMove,
  controls,
  auto = false,
  finished,
  summary = true,
  links,
  provisional,
}: {
  pool: DraftPool;
  // For a live season's results, the server exposes the order that was used.
  draftOrder?: string;
  draftRoundOrders?: string[][];
  // The squad the viewer captains
  captain?: string;
  // Salaries not locked in yet: each pilot's provisional salary and the season it comes from, if earlier.
  // Given, the pool marks every salary as not final.
  provisional?: Record<number, { salary: number; from: string | null }> | null;
  // The viewer runs the league, and may act for any squad
  operator?: boolean;
  // The server's time when the page was made, so the clock does not depend on the viewer's own
  now?: number;
  live?: Live;
  onMove?: Action;
  // Extra buttons for the status strip, such as the mock draft's undo
  controls?: ReactNode;
  // The squad on the clock is being picked for automatically
  auto?: boolean;
  // The draft is over. Defaults to a draft that has ended with picks on record.
  finished?: boolean;
  // Whether a finished draft gets a status strip; a page that states the outcome itself turns it off
  summary?: boolean;
  links?: BoardLinks;
}) {
  const [sort, setSort] = useState<'salary' | 'name'>('salary');
  const [choice, setChoice] = useState<{ player: number; squad: string; turn: number; since?: number } | null>(null);
  const [fullGrid, setFullGrid] = useState(false);
  const gridId = useId();
  const confirmation = useRef<HTMLDivElement>(null);
  const d = pool.draft,
    lot = d?.lot;
  // An operator acts for the squad they choose; left alone, for whichever squad is on the clock
  const [actFor, setActFor] = useState('');
  const captain = operator && live ? actFor || own || d?.next : own;
  const over = !d && (finished ?? pool.picks.length > 0);
  // What a finished draft has to show: its picks, or failing that the squads it produced
  const outcome = pool.picks.length > 0 || pool.squads.some((t) => t.roster.some((id) => id !== t.captain));
  const evaluating = d && (captain ?? d.next);
  const canPick = !!d && captain === d.next && !lot && !auto;
  const budget = captain && d ? remainingBudget(pool, captain) : undefined;
  // What the squad may bid: its credits, less one held back for each further place it must fill
  const canSpend = captain && d ? spendable(pool, captain) : 0;
  const extra: Record<string, string> = {};
  if (operator && live && captain) extra.squad = captain;
  if (d && !lot) extra.turn = String(d.pick);
  const actionProps = { live, onMove, extra };
  // Until salaries are final, the pool sorts by the provisional ones
  const salaryOf = (id: number) => (provisional ? provisional[id]?.salary : pool.salaries[id]);
  const poolIds = available(pool).sort(
    (a, b) =>
      (sort === 'salary' && rated(pool) ? (salaryOf(b) ?? -1) - (salaryOf(a) ?? -1) : 0) ||
      pool.players[a].localeCompare(pool.players[b]),
  );
  // A choice only stands for the turn it was made on
  const selected =
    canPick &&
    d.format === 'regular' &&
    choice &&
    choice.squad === captain &&
    choice.turn === d.pick &&
    choice.since === d.since &&
    !blocked(pool, choice.squad, choice.player)
      ? choice.player
      : undefined;
  const auction = d?.format === 'auction';
  const nominationLabel = 'Nominate · ' + auctionOpeningBid + '\u00a0cr';
  const latest = pool.picks.at(-1);
  const round = d ? Math.floor(d.pick / pool.squads.length) : 0;
  const roundOrder = d?.roundOrders?.[round]?.filter((id) =>
    placesLeft(pool, id) > 0 || pool.picks.some((pick) =>
      pick.squad === id && pick.turn !== undefined && Math.floor(pick.turn / pool.squads.length) === round),
  );
  // Show the next squad assuming this pick is made, skipping squads that would be full.
  let next: string | undefined;
  if (d?.format === 'regular' && poolIds.length > 1) {
    for (let offset = 1; offset <= pool.squads.length * 2; offset++) {
      const squad = turnSquad(pool, d.pick + offset);
      if (!squad) break;
      if (placesLeft(pool, squad) <= Number(squad === d.next)) continue;
      next = squad;
      break;
    }
  }
  const lotStanding =
    lot && captain
      ? captain === lot.leader
        ? (operator && captain !== own ? 'This squad holds' : 'You hold') + ' the high bid.'
        : lot.passed.includes(captain)
          ? (operator && captain !== own ? 'This squad' : 'You') + ' passed on this pilot.'
          : blocked(pool, captain, lot.player)
            ? blocked(pool, captain, lot.player)!.brief + ' for your squad.'
            : canSpend <= lot.bid
              ? 'Not enough credits to raise.'
              : undefined
      : undefined;
  const canBid = lot && captain && captain !== lot.leader && !lot.passed.includes(captain);
  // On a wide screen the board and the pool take the height left under the status strip and scroll inside it,
  // so the page itself stays still. The floor keeps both usable in a short window.
  const columns = useRef<HTMLDivElement>(null);
  const fit = () => {
    const el = columns.current;
    if (!el) return;
    // A finished board has no pool beside it to keep in view, so it runs its full height
    if (!d) {
      el.style.setProperty('--room-height', 'none');
      return;
    }
    const below = parseFloat(getComputedStyle(el.closest('.shell') ?? document.body).paddingBottom) || 0;
    const room = window.innerHeight - (el.getBoundingClientRect().top + window.scrollY) - below;
    el.style.setProperty('--room-height', Math.max(352, Math.floor(room)) + 'px');
  };
  useLayoutEffect(fit);
  useEffect(() => {
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  useEffect(() => {
    if (selected !== undefined) confirmation.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  const yourTurn = !!live && canPick && captain === own;
  const showActions = canBid || (canPick && selected === undefined) || (operator && live && d) || controls;
  const canShowGrid = hasPickOrder(pool);
  const boardSection = (d || (over && outcome)) && (
    <section className="draft-picks" key="board" data-full-grid={canShowGrid && fullGrid ? true : undefined}>
      <header className="draft-picks-heading">
        <h2>{over ? 'Draft results' : 'Draft board'}</h2>
        {canShowGrid && (
          <button type="button" className="draft-grid-toggle quiet" aria-controls={gridId} aria-expanded={fullGrid} onClick={() => setFullGrid(!fullGrid)}>
            {fullGrid ? 'Show squad view' : 'Show full grid'}
          </button>
        )}
      </header>
      {roundOrder && (
        <p className="draft-round-order">
          <strong>Round order</strong>{' '}
          {roundOrder.map((id, i) => <span key={id}>{i > 0 && ' → '}<SquadName pool={pool} id={id} /></span>)}
        </p>
      )}
      <PickBoard pool={pool} links={over ? links : undefined} id={gridId} draftOrder={draftOrder} draftRoundOrders={draftRoundOrders} />
      <SquadPicks pool={pool} initial={captain ?? d?.next} />
    </section>
  );
  const poolSection = !over && (poolIds.length > 0 || !d) && (
    <section className="draft-pool" key="pool">
      <header className="draft-pool-head">
        <h2>Player pool</h2>
        {poolIds.length > 0 && <span className="roster-count">{poolIds.length} left</span>}
        {poolIds.length > 1 && rated(pool) && (
          <div className="sort-toggle" role="group" aria-label="Sort pilots by">
            {(['salary', 'name'] as const).map((key) => (
              <button key={key} type="button" aria-pressed={sort === key} onClick={() => setSort(key)}>
                {key === 'salary' ? 'Salary' : 'Name'}
              </button>
            ))}
          </div>
        )}
      </header>
      {poolIds.length ? (
        <ul className="pilot-cards">
          {poolIds.map((id) => {
            let reason = evaluating ? blocked(pool, evaluating, id) : undefined;
            if (lot) reason = undefined;
            else if (!reason && auction && evaluating && spendable(pool, evaluating) < auctionOpeningBid)
              reason = { message: 'This squad has no credits left to open the bidding.', brief: 'Budget spent' };
            const onBlock = lot?.player === id;
            const state = onBlock ? 'lot' : reason ? 'blocked' : selected === id ? 'chosen' : undefined;
            return (
              <li key={id} className="pilot-card" data-state={state}>
                <span className="pilot-name" title={pool.players[id]}>
                  {pool.players[id]}
                </span>
                {rated(pool) && (provisional ? (
                  <ProvisionalSalary name={pool.players[id]} value={provisional[id]} />
                ) : (
                  <span className="pilot-salary" aria-label={'Salary ' + (pool.salaries[id] ?? 'unrated')}>
                    {pool.salaries[id] ?? '–'}
                  </span>
                ))}
                {onBlock && <span className="pilot-note">On the block</span>}
                {reason && (
                  <span className="pilot-note" title={reason.message}>
                    {reason.brief}
                  </span>
                )}
                {/* A captain's card always carries its button, so the cards keep their size between turns */}
                {d && captain && !reason && !onBlock && (auction && canPick ? (
                  <DraftAction
                    {...actionProps}
                    action="nominate"
                    label={nominationLabel}
                    ariaLabel={'Nominate ' + pool.players[id] + ' for ' + auctionOpeningBid + ' credit'}
                    player={id}
                  />
                ) : (
                  <button
                    type="button"
                    disabled={!canPick}
                    aria-label={(selected === id ? 'Cancel selection of' : auction ? 'Nominate' : 'Pick') + ' ' + pool.players[id]}
                    aria-pressed={live && !auction ? selected === id : undefined}
                    onClick={() =>
                      d.format === 'regular' && !live
                        ? onMove!('pick', id, 0)
                        : setChoice(selected === id ? null : { player: id, squad: captain, turn: d.pick, since: d.since })
                    }
                  >
                    {selected === id ? 'Cancel' : auction ? nominationLabel : 'Pick'}
                  </button>
                ))}
                {selected === id && (
                  <div className="pilot-confirmation" ref={confirmation}>
                    <DraftAction {...actionProps} action="pick" weight="primary" label={'Confirm ' + pool.players[id]} player={id} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p>No pilots are in the draft pool yet.</p>
      )}
    </section>
  );
  return (
    <div className="draft-room" data-format={d?.format}>
      {(d || (over && outcome && summary) || controls) && (
        <section className="draft-status" aria-label="Draft status" data-live={d && live ? true : undefined} data-your-turn={yourTurn || undefined}>
          <div className="draft-status-turn">
            <div className="draft-status-main" aria-live="polite">
              {d && !lot && (
                <>
                  <p className="eyebrow">
                    {d.format === 'regular'
                      ? 'Round ' + (Math.floor(d.pick / pool.squads.length) + 1) + ' · Pick ' + (pool.picks.length + 1) + ' of ' + (pool.picks.length + poolIds.length)
                      : 'Auction · ' + poolIds.length + ' pilots left'}
                  </p>
                  <h2>
                    {yourTurn ? (d.format === 'regular' ? 'Your turn to pick' : 'Your turn to nominate') : (
                      <><SquadName pool={pool} id={d.next} />{d.format === 'regular' ? ' is on the clock' : ' nominates next'}</>
                    )}
                    {auto && <small>Auto-pick</small>}
                  </h2>
                  {yourTurn && <p><SquadName pool={pool} id={d.next} /></p>}
                </>
              )}
              {lot && (
                <>
                  <p className="eyebrow">On the block{rated(pool) && ' · Salary ' + pool.salaries[lot.player]}</p>
                  <h2>{pool.players[lot.player]}</h2>
                  <p>
                    High bid: {lot.bid} {lot.bid === 1 ? 'credit' : 'credits'} from <SquadName pool={pool} id={lot.leader} />
                  </p>
                </>
              )}
              {over && outcome && (
                <>
                  <p className="eyebrow">{pool.picks.length ? pool.picks.length + ' picks' : 'Pick order not recorded'}</p>
                  <h2>Draft complete</h2>
                </>
              )}
              {auction && budget !== undefined && (
                <p>
                  {budget} credits left{canSpend < budget && ' · Max bid ' + canSpend}
                </p>
              )}
              {lotStanding && <p>{lotStanding}</p>}
            </div>
            {d && live && !!pool.formation?.clock && (
              <DraftClock
                key={d.pick + ':' + d.since + ':' + (lot ? lot.player + ':' + lot.bid : '')}
                since={d.since ?? 0}
                seconds={pool.formation.clock}
                now={now}
                live={live}
                call={!!own || operator}
                action={lot ? 'raise' : auction ? 'nominate' : 'pick'}
              />
            )}
          </div>
          {d && (next || latest || lot) && (
            <div className="draft-status-summary" aria-live="polite">
              {next && <p><span>Up next</span> <SquadName pool={pool} id={next} /></p>}
              {lot && <p><span>Nominated by</span> <SquadName pool={pool} id={d.next} /></p>}
              {latest && <p><span>Latest pick</span> <strong>{pool.players[latest.player]}</strong> · <SquadName pool={pool} id={latest.squad} />{latest.price !== undefined && ' · ' + latest.price + ' cr'}</p>}
            </div>
          )}
          {showActions && (
            <div className="draft-actions">
              {lot && canBid && (
                <>
                  {!lotStanding &&
                    [1, 5]
                      .filter((step) => lot.bid + step <= canSpend)
                      .map((step) => (
                        <DraftAction
                          key={'quick:' + lot.player + ':' + lot.bid + ':' + step}
                          {...actionProps}
                          action="bid"
                          weight={step === 1 ? 'primary' : 'default'}
                          label={'Bid ' + (lot.bid + step)}
                          player={lot.player}
                          amount={lot.bid + step}
                        />
                      ))}
                  <DraftAction {...actionProps} action="passBid" label="Pass" player={lot.player} />
                  {!lotStanding && (
                    <DraftAction
                      key={'custom:' + lot.player + ':' + lot.bid}
                      {...actionProps}
                      action="bid"
                      label="Raise bid"
                      player={lot.player}
                      minimum={lot.bid + 1}
                      limit={canSpend}
                    />
                  )}
                </>
              )}
              {canPick && selected === undefined && (
                <DraftAction {...actionProps} action="skipTurn" label="Skip this turn" weight="quiet" />
              )}
              {operator && live && d && (
                <label className="act-as">
                  Acting for
                  <select value={actFor} onChange={(e) => setActFor(e.target.value)}>
                    <option value="">{own ? 'My own squad' : 'The squad on the clock'}</option>
                    {pool.squads.filter((t) => t.id !== own).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </label>
              )}
              {controls}
            </div>
          )}
        </section>
      )}
      <div
        ref={columns}
        className={'draft-columns' + (boardSection && poolSection ? '' : ' single')}
        style={{ ['--board-min' as string]: 'calc(3.75rem + ' + pool.squads.length + ' * 5.25rem)' }}
      >
        {d && captain ? [poolSection, boardSection] : [boardSection, poolSection]}
      </div>
    </div>
  );
}

// Counts down the time a squad has to pick, or a bid has to be beaten. When it runs out, the browser of
// anyone entitled to act calls time, and the server does the rest once it agrees the time has passed.
function DraftClock({ since, seconds, now, live, call, action }: { since: number; seconds: number; now?: number; live: Live; call: boolean; action: 'pick' | 'nominate' | 'raise' }) {
  // How far the viewer's clock is from the server's, taken once when the page arrives
  const [skew] = useState(() => (now ? now - Date.now() : 0));
  const [left, setLeft] = useState(() => Math.ceil((since + seconds * 1000 - (now ?? Date.now())) / 1000));
  const called = useRef(false);
  useEffect(() => {
    const tick = () => {
      const remaining = Math.ceil((since + seconds * 1000 - (Date.now() + skew)) / 1000);
      setLeft(remaining);
      if (remaining > 0 || called.current || !call) return;
      called.current = true;
      // Several browsers reach zero together; a short random wait lets one go first
      setTimeout(() => startTransition(() => void submitCommand('clockOut', live.id, live.revision, { message: '' }, new FormData())), 300 + Math.random() * 1200);
    };
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [since, seconds, skew, call, live.id, live.revision]);
  const shown = Math.max(0, left);
  return (
    <p className="draft-clock" data-low={shown <= 10 ? 'true' : undefined} role="timer">
      <b>{Math.floor(shown / 60)}:{String(shown % 60).padStart(2, '0')}</b>
      <span>{shown > 0 ? 'to ' + action : 'Time is up'}</span>
    </p>
  );
}

// A salary that isn't final: the provisional figure, dimmed and marked, or a question mark when there is none.
// Its tooltip says where the figure comes from.
function ProvisionalSalary({ name, value }: { name: string; value?: { salary: number; from: string | null } }) {
  const said = value
    ? (value.from ? value.from + ' salary' : 'Set so far') + ', not final'
    : 'No salary yet';
  return (
    <span className={'pilot-salary provisional' + (value ? '' : ' unknown')} title={said} aria-label={name + ': ' + (value ? 'salary ' + value.salary + ', ' : '') + said.toLowerCase()}>
      {value ? value.salary : '?'}
    </span>
  );
}
