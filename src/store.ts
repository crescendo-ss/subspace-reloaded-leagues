// Storage, on Postgres. A season is kept whole as one JSON document with its league, address and revision
// beside it, because the league's rules work on a season as a unit. Two things are also kept as rows so they
// can be looked up without opening every season: which season owns a fixture attempt, and each pilot's
// statistics for each match.
import { isActive } from './attempts.ts';
import { upgrade } from './upgrade.ts';
import type { League, Match, Season, StoredSeason } from './types.ts';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { invariant, need } from './league.ts';
import { resourceState, updateVersions } from './revisions.ts';
import { assignSeasonUrls, availableSlug } from './urls.ts';
import { announcementChanges, type PlayerAnnouncement } from './announcements.ts';
import { surveyOpen } from './salary-survey.ts';

// Addresses are /league/season/page, so these names are taken by the site and by each league's own pages.
export const reservedLeagueSlugs = ['account', 'api', 'auth', 'leagues', 'seasons', 'webhooks', 'images', 'fonts', 'new'];
export const reservedSeasonSlugs = ['new', 'seasons', 'manage', 'champions', 'pilots'];
// Raised when the tables or the store's own functions change, so a development server reopens its connection
export const storeVersion = 11;

// Postgres returns 64-bit integers as text. Profile IDs and millisecond times are well within a JS number.
pg.types.setTypeParser(20, Number);

type Rows = Record<string, any>[];
// Runs one statement, inside a transaction when it was handed out by one
export type Query = (sql: string, params?: unknown[]) => Promise<{ rows: Rows; rowCount: number }>;

const announcementTable = `
  CREATE TABLE IF NOT EXISTS announcements(
    id TEXT PRIMARY KEY,
    season_id TEXT NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
    event_key TEXT NOT NULL,
    player BIGINT NOT NULL,
    content JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    expires_at TIMESTAMPTZ,
    read_at TIMESTAMPTZ,
    UNIQUE(season_id, event_key, player)
  );
  CREATE INDEX IF NOT EXISTS announcements_unread ON announcements(player, created_at DESC) WHERE read_at IS NULL;
`;

// The salary survey. Its answers are kept apart from the season, whose record is published, because only
// the league's operators may see who rated whom. A rater's head-to-head picks suggest their ratings: a null
// pick is "can't say". Their submitted ratings are what count: a null rating is "don't know".
const salaryRatingTable = `
  CREATE TABLE IF NOT EXISTS salary_ratings(
    season_id TEXT NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
    rater BIGINT NOT NULL,
    pilot BIGINT NOT NULL,
    rating NUMERIC(4,2),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY(season_id, rater, pilot)
  );
  CREATE TABLE IF NOT EXISTS salary_matchups(
    season_id TEXT NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
    rater BIGINT NOT NULL,
    low BIGINT NOT NULL,
    high BIGINT NOT NULL,
    a BIGINT NOT NULL,
    pick BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(season_id, rater, low, high),
    CHECK (low < high AND (a = low OR a = high) AND (pick IS NULL OR pick = low OR pick = high))
  );
`;

const tables = `
  CREATE TABLE IF NOT EXISTS leagues(
    position BIGINT GENERATED ALWAYS AS IDENTITY,
    id TEXT PRIMARY KEY,
    data JSON NOT NULL,
    slug TEXT GENERATED ALWAYS AS (data ->> 'slug') STORED UNIQUE
  );
  CREATE TABLE IF NOT EXISTS seasons(
    position BIGINT GENERATED ALWAYS AS IDENTITY,
    id TEXT PRIMARY KEY,
    data JSON NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,
    league TEXT GENERATED ALWAYS AS (data ->> 'league') STORED,
    slug TEXT GENERATED ALWAYS AS (data ->> 'slug') STORED,
    name TEXT GENERATED ALWAYS AS (data ->> 'name') STORED,
    finished BOOLEAN GENERATED ALWAYS AS ((data ->> 'champion') IS NOT NULL OR coalesce((data ->> 'closed')::boolean, false)) STORED,
    started BOOLEAN GENERATED ALWAYS AS (json_array_length(data -> 'matches') > 0) STORED,
    UNIQUE (league, slug)
  );
  CREATE TABLE IF NOT EXISTS schema_version(version INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS identities(id BIGINT PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, profile BIGINT NOT NULL, expires BIGINT NOT NULL);
  CREATE TABLE IF NOT EXISTS oauth(token TEXT PRIMARY KEY, expires BIGINT NOT NULL);
  CREATE TABLE IF NOT EXISTS deliveries(id TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS fixture_attempts(
    external_id TEXT PRIMARY KEY,
    season_id TEXT NOT NULL,
    match_id TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS match_stats(
    league TEXT NOT NULL,
    season_id TEXT NOT NULL,
    match_id TEXT NOT NULL,
    player BIGINT NOT NULL,
    squad TEXT NOT NULL,
    won BOOLEAN NOT NULL,
    playoff BOOLEAN NOT NULL,
    metrics JSONB NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL
  );
  CREATE INDEX IF NOT EXISTS match_stats_match ON match_stats(season_id, match_id);
  CREATE INDEX IF NOT EXISTS match_stats_player ON match_stats(player);
  CREATE INDEX IF NOT EXISTS match_stats_league ON match_stats(league);
  ${announcementTable}
  ${salaryRatingTable}
`;

// Changes to a database that already exists, in order. `tables` always describes the newest shape, so a new
// database starts at the last of these and an older one runs the ones it has not had. Add to the end, and
// never edit one that has shipped. Each should be safe to run twice.
export const migrations: string[] = [
  // 1. What a list of seasons needs, kept beside the document so the document is not parsed to list them
  `ALTER TABLE seasons
     ADD COLUMN IF NOT EXISTS name TEXT GENERATED ALWAYS AS (data ->> 'name') STORED,
     ADD COLUMN IF NOT EXISTS finished BOOLEAN GENERATED ALWAYS AS ((data ->> 'champion') IS NOT NULL OR coalesce((data ->> 'closed')::boolean, false)) STORED,
     ADD COLUMN IF NOT EXISTS started BOOLEAN GENERATED ALWAYS AS (json_array_length(data -> 'matches') > 0) STORED`,
  announcementTable,
  // 3. The salary survey
  salaryRatingTable,
  // 4. Survey salaries in quarters, such as 7.25
  'ALTER TABLE salary_ratings ALTER COLUMN rating TYPE NUMERIC(4,2)',
];

function attempts(s: Season) {
  const byExternalId = new Map<string, string>();
  for (const m of s.matches) {
    for (const a of m.attempts) {
      invariant(!byExternalId.has(a.externalId), 'Duplicate fixture attempt ID.');
      byExternalId.set(a.externalId, m.id);
    }
  }
  return byExternalId;
}
// One row for each pilot in each match that has a result, as the statistics table holds them
function statRows(m: Match) {
  return (m.result?.players ?? []).map((p) => ({
    player: p.id,
    squad: p.squad,
    won: m.result!.winner === p.squad,
    metrics: p.metrics,
  }));
}
// What a match contributes to the statistics table, as text, so a change to it can be noticed
const stats = (s: Season) =>
  new Map(s.matches.filter((m) => m.result).map((m) => [m.id, JSON.stringify([m.result!.recordedAt, !!m.series, statRows(m)])]));

// A signed-up pilot who has not started the salary survey is invited to take it; the invitation goes once
// they make a pick or submit a salary. A pilot who has started is told about each pilot who signs up after
// they started and whom they have not rated, so they can place the newcomer before the draft. That notice
// goes once they rate that pilot, if either of them withdraws, or when the draft starts and the survey closes.
// Kept apart from the survey:<pilot> notices, whose keys name a pilot
const surveyInvite = 'survey-invite';
async function syncSurveyNotices(tx: Query, s: Season) {
  if (!surveyOpen(s)) {
    await tx("DELETE FROM announcements WHERE season_id=$1 AND (event_key LIKE 'survey:%' OR event_key=$2)", [s.id, surveyInvite]);
    return;
  }
  await tx('DELETE FROM announcements WHERE season_id=$1 AND event_key=$2 AND NOT player = ANY($3::bigint[])', [
    s.id, surveyInvite, Object.keys(s.players).map(Number),
  ]);
  const ids = Object.keys(s.players).map(Number);
  await tx(
    `DELETE FROM announcements WHERE season_id=$1 AND event_key LIKE 'survey:%'
     AND (NOT player = ANY($2::bigint[]) OR NOT substring(event_key from 8)::bigint = ANY($2::bigint[]))`,
    [s.id, ids],
  );
  const started = (
    await tx(
      `SELECT rater, min(at) AS since FROM (
         SELECT rater, created_at AS at FROM salary_matchups WHERE season_id=$1
         UNION ALL SELECT rater, updated_at FROM salary_ratings WHERE season_id=$1) began
       GROUP BY rater`,
      [s.id],
    )
  ).rows.filter((row) => Object.hasOwn(s.players, Number(row.rater)));
  const draftAt = s.draftAt && Date.parse(s.draftAt) > Date.now() ? s.draftAt : null;
  const begun = new Set(started.map((row) => Number(row.rater)));
  const invited = Object.keys(s.players).map(Number).filter((pilot) => !begun.has(pilot));
  if (invited.length)
    await tx(
      `INSERT INTO announcements (id, season_id, event_key, player, content, expires_at)
       SELECT ids.id, $1, $2, ids.player, $3, $4 FROM unnest($5::text[], $6::bigint[]) AS ids(id, player)
       ON CONFLICT (season_id, event_key, player) DO NOTHING`,
      [
        s.id, surveyInvite,
        JSON.stringify({
          title: 'Suggest salaries for ' + s.name,
          detail: 'Pick between pilots in quick head-to-heads, then check your suggested salaries before the draft.',
          path: '/salaries',
          ...(draftAt && { date: draftAt, deadline: 'draft' as const }),
        }),
        draftAt, invited.map(() => randomUUID()), invited,
      ],
    );
  if (!started.length) return;
  const rated = new Set((await tx('SELECT rater, pilot FROM salary_ratings WHERE season_id=$1', [s.id])).rows.map((row) => row.rater + ':' + row.pilot));
  for (const row of started) {
    const rater = Number(row.rater), since = (row.since as Date).getTime();
    for (const pilot of ids) {
      const joined = Date.parse(s.signups?.[pilot] ?? '');
      if (pilot === rater || !(joined > since) || rated.has(rater + ':' + pilot)) continue;
      const content = {
        title: 'Suggest a salary for ' + s.players[pilot],
        detail: s.players[pilot] + ' signed up. Update your salary survey to include the new player.',
        path: '/salaries',
        ...(draftAt && { date: draftAt, deadline: 'draft' as const }),
      };
      await tx(
        `INSERT INTO announcements (id, season_id, event_key, player, content, expires_at) VALUES($1,$2,$3,$4,$5,$6)
         ON CONFLICT (season_id, event_key, player) DO NOTHING`,
        [randomUUID(), s.id, 'survey:' + pilot, rater, JSON.stringify(content), draftAt],
      );
    }
  }
}

function championRoster(s: Season) {
  return s.champion ? s.squads.find((squad) => squad.id === s.champion)?.roster.slice() : undefined;
}

export async function openStore(
  url: string,
  { schema }: { schema?: string } = {},
) {
  need(!schema || /^[a-z_][a-z0-9_]*$/.test(schema), 'A database schema name uses lowercase letters, digits and underscores.');
  // With a schema, everything this store does stays inside it: the demo and each test run have their own.
  const pool = new pg.Pool({ connectionString: url, max: 10, options: schema ? '-c search_path=' + schema : undefined });
  const query: Query = async (sql, params) => {
    const result = await pool.query(sql, params);
    return { rows: result.rows, rowCount: result.rowCount ?? 0 };
  };
  async function transaction<T>(fn: (tx: Query) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const value = await fn(async (sql, params) => {
        const result = await client.query(sql, params);
        return { rows: result.rows, rowCount: result.rowCount ?? 0 };
      });
      await client.query('COMMIT');
      return value;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
  // Holds a lock that every process opening this database respects, for work that must happen only once:
  // creating the tables, and filling an empty database. The web server and the worker start together.
  async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('SELECT pg_advisory_lock(hashtext($1))', ['deepspace:' + (schema ?? 'public')]);
      return await fn();
    } finally {
      await client.query('SELECT pg_advisory_unlock(hashtext($1))', ['deepspace:' + (schema ?? 'public')]).catch(() => {});
      client.release();
    }
  }
  await exclusive(async () => {
    if (schema) await query('CREATE SCHEMA IF NOT EXISTS ' + schema);
    // A database that had seasons before it had a version is at version 0; a new one is already current
    const existed = (await query(`SELECT to_regclass('seasons') IS NOT NULL AS found`)).rows[0].found;
    // A new installation starts with no leagues: a site admin creates the first one.
    await query(tables);
    const recorded = (await query('SELECT version FROM schema_version')).rows[0];
    let version = recorded ? Number(recorded.version) : existed ? 0 : migrations.length;
    if (!recorded) await query('INSERT INTO schema_version VALUES($1)', [version]);
    for (; version < migrations.length; version++) {
      const step = version;
      await transaction(async (tx) => {
        await tx(migrations[step]);
        await tx('UPDATE schema_version SET version=$1', [step + 1]);
      });
    }
  });

  const stored = (row: Rows[number]): StoredSeason => upgrade({ ...row.data, revision: Number(row.revision) });
  // By ID, or by address within a league. Without a league, an address finds the oldest season that has
  // it, which is how links from before leagues existed still resolve.
  const read = async (idOrSlug: string, league?: string): Promise<StoredSeason> => {
    const { rows } = await query(
      `SELECT data, revision FROM seasons
       WHERE id=$1 OR (slug=$1 AND ($2::text IS NULL OR league=$2))
       ORDER BY (id=$1) DESC, position LIMIT 1`,
      [idOrSlug, league ?? null],
    );
    need(rows[0], 'Season not found.', 404);
    return stored(rows[0]);
  };
  const league = async (idOrSlug: string): Promise<League> => {
    const { rows } = await query('SELECT data FROM leagues WHERE id=$1 OR slug=$1', [idOrSlug]);
    need(rows[0], 'League not found.', 404);
    return rows[0].data;
  };
  const seasonsOf = async (leagueId?: string, run: Query = query) =>
    (
      await run(
        `SELECT id, name, slug, league, finished, started
         FROM seasons WHERE $1::text IS NULL OR league=$1 ORDER BY position DESC`,
        [leagueId ?? null],
      )
    ).rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      slug: String(row.slug),
      league: String(row.league),
      // Over: it has a champion, or an operator closed it
      over: !!row.finished,
      started: !!row.started,
    }));
  // Keep the lookup tables in step with a season, changing only the rows whose match changed.
  async function index(tx: Query, s: Season, previousAttempts: Map<string, string>, previousStats: Map<string, string>) {
    const next = attempts(s);
    for (const [id, match] of previousAttempts)
      if (next.get(id) !== match) await tx('DELETE FROM fixture_attempts WHERE external_id=$1 AND season_id=$2', [id, s.id]);
    for (const [id, match] of next)
      if (previousAttempts.get(id) !== match)
        await tx('INSERT INTO fixture_attempts(external_id,season_id,match_id) VALUES($1,$2,$3)', [id, s.id, match]);
    const nextStats = stats(s);
    for (const id of new Set([...previousStats.keys(), ...nextStats.keys()])) {
      if (previousStats.get(id) === nextStats.get(id)) continue;
      await tx('DELETE FROM match_stats WHERE season_id=$1 AND match_id=$2', [s.id, id]);
      const m = s.matches.find((match) => match.id === id);
      if (!m?.result) continue;
      for (const row of statRows(m))
        await tx(
          `INSERT INTO match_stats(league,season_id,match_id,player,squad,won,playoff,metrics,recorded_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [s.league, s.id, m.id, row.player, row.squad, row.won, !!m.series, JSON.stringify(row.metrics), m.result.recordedAt],
        );
    }
  }
  return {
    version: storeVersion,
    query,
    exclusive,
    read,
    async locateAttempt(id: string) {
      const row = (await query('SELECT season_id, match_id FROM fixture_attempts WHERE external_id=$1', [id])).rows[0];
      return row && { seasonId: String(row.season_id), matchId: String(row.match_id) };
    },
    async list(leagueId?: string) {
      const { rows } = await query(
        'SELECT data, revision FROM seasons WHERE $1::text IS NULL OR league=$1 ORDER BY position DESC',
        [leagueId ?? null],
      );
      return rows.map(stored);
    },
    // Seasons still being played: the only ones with bookings to keep in step, however long the history
    unfinished: async () => (await query('SELECT data, revision FROM seasons WHERE NOT finished ORDER BY position DESC')).rows.map(stored),
    league,
    leagues: async (): Promise<League[]> => (await query('SELECT data FROM leagues ORDER BY position')).rows.map((row) => row.data),
    insertLeague(name: string, tagline = '') {
      return transaction(async (tx) => {
        // One league is named at a time, so two cannot take the same address
        await tx('SELECT pg_advisory_xact_lock(hashtext($1))', ['deepspace:league-names']);
        const taken = new Set((await tx('SELECT id, slug FROM leagues')).rows.flatMap((row) => [row.id, row.slug]));
        const created: League = {
          id: randomUUID(),
          slug: availableSlug(name, 'league', (value) => reservedLeagueSlugs.includes(value) || taken.has(value)),
          name,
          tagline,
          operators: [],
        };
        await tx('INSERT INTO leagues(id,data) VALUES($1,$2)', [created.id, JSON.stringify(created)]);
        return created;
      });
    },
    // The address stays the same when a league is renamed, so links to it keep working.
    editLeague(id: string, fn: (league: League) => void) {
      return transaction(async (tx) => {
        const row = (await tx('SELECT data FROM leagues WHERE id=$1 OR slug=$1 FOR UPDATE', [id])).rows[0];
        need(row, 'League not found.', 404);
        const current: League = row.data;
        fn(current);
        await tx('UPDATE leagues SET data=$1 WHERE id=$2', [JSON.stringify(current), current.id]);
        return current;
      });
    },
    // A league goes with everything in it: its seasons and their squads, results and statistics. It is refused
    // while a match is booked with Reloaded or being played, whose result would arrive for a league that is gone.
    deleteLeague(id: string) {
      return transaction(async (tx) => {
        need((await tx('SELECT 1 FROM leagues WHERE id=$1 FOR UPDATE', [id])).rowCount, 'League not found.', 404);
        const seasons = (await tx('SELECT id, data FROM seasons WHERE league=$1 FOR UPDATE', [id])).rows;
        for (const row of seasons) {
          const s: Season = row.data;
          const busy = s.matches.some((m) => m.attempts.some((a) => isActive(a)));
          need(!busy, s.name + ' has a match booked or being played. Wait for it to finish, or cancel it, before deleting the league.', 409);
        }
        await tx('DELETE FROM match_stats WHERE league=$1', [id]);
        await tx('DELETE FROM fixture_attempts WHERE season_id = ANY($1)', [seasons.map((row) => String(row.id))]);
        await tx('DELETE FROM seasons WHERE league=$1', [id]);
        await tx('DELETE FROM leagues WHERE id=$1', [id]);
        return seasons.length;
      });
    },
    // A league's season in progress: the newest one that is not over. A league has at most one.
    activeSeason: async (leagueId: string, run?: Query) => (await seasonsOf(leagueId, run)).find((entry) => !entry.over),
    // The season a league's home shows: the one in progress, or failing that its most recent.
    async currentSeasonSlug(leagueId: string) {
      const entries = await seasonsOf(leagueId);
      return (entries.find((entry) => !entry.over) ?? entries[0])?.slug;
    },
    // Sessions that have run out are of no use to anyone
    pruneSessions: () => query('DELETE FROM sessions WHERE expires<=$1', [Date.now()]),
    listSeasonNames: seasonsOf,
    // `check` runs once the league is locked, for a rule that must hold at the moment of creation.
    insert(s: Season, check?: (tx: Query) => Promise<void>) {
      return transaction(async (tx) => {
        // A season made without a league joins the first one.
        // A season saved without naming a league joins the oldest one
        s.league ??= (await tx('SELECT id FROM leagues ORDER BY position LIMIT 1')).rows[0]?.id;
        need(s.league, 'Create a league before its first season.', 404);
        // Seasons are added to a league one at a time, so two cannot take the same address
        need((await tx('SELECT 1 FROM leagues WHERE id=$1 FOR UPDATE', [s.league])).rowCount, 'League not found.', 404);
        await check?.(tx);
        const taken = new Set((await tx('SELECT slug FROM seasons WHERE league=$1', [s.league])).rows.map((row) => row.slug));
        const slug = availableSlug(s.name, 'season', (value) => reservedSeasonSlugs.includes(value) || taken.has(value));
        assignSeasonUrls(s);
        const { revision: _revision, resourceVersions: _versions, slug: _slug, ...data } = s as StoredSeason;
        await tx('INSERT INTO seasons(id,data) VALUES($1,$2)', [s.id, JSON.stringify({ ...data, slug, championRoster: championRoster(s) })]);
        await index(tx, s, new Map(), new Map());
        return slug;
      });
    },
    // The season's row is locked while `fn` changes it, so two changes to one season never interleave.
    // Returning false from `fn` leaves the revision alone unless something a client depends on changed.
    edit(id: string, fn: (s: StoredSeason, tx: Query) => void | boolean | Promise<void | boolean>) {
      return transaction(async (tx) => {
        const row = (await tx('SELECT data, revision FROM seasons WHERE id=$1 FOR UPDATE', [id])).rows[0];
        need(row, 'Season not found.', 404);
        // As stored, to tell afterwards whether anything changed
        const original = JSON.stringify(row.data);
        const s = stored(row);
        const champion = s.champion;
        const winningRoster = s.championRoster ?? championRoster(s);
        const before = resourceState(s),
          originalAttempts = attempts(s),
          originalStats = stats(s);
        const requestedBump = (await fn(s, tx)) !== false;
        // A release or trade after the final cannot transfer a title to a different pilot.
        s.championRoster = champion === s.champion ? winningRoster : championRoster(s);
        assignSeasonUrls(s);
        const changedVersions = updateVersions(before, s);
        const bump = requestedBump || !!changedVersions;
        const { revision, ...data } = s;
        if (bump)
          data.resourceVersions = changedVersions ??
            s.resourceVersions ?? { baseline: revision, changed: {} };
        await index(tx, s, originalAttempts, originalStats);
        if (bump) {
          const { add, remove, withdrawn } = announcementChanges(JSON.parse(original), s);
          if (remove.length) await tx('DELETE FROM announcements WHERE season_id=$1 AND event_key=ANY($2)', [s.id, remove]);
          if (withdrawn.length) await tx("DELETE FROM announcements WHERE season_id=$1 AND event_key='draft-date' AND player=ANY($2)", [s.id, withdrawn]);
          const was = JSON.parse(original);
          if (Object.keys(was.players ?? {}).join() !== Object.keys(s.players).join() || surveyOpen(was) !== surveyOpen(s))
            await syncSurveyNotices(tx, s);
          for (const event of add) {
            await tx(
              `INSERT INTO announcements (id, season_id, event_key, player, content, expires_at)
               SELECT ids.id, $1, $2, ids.player, $3, $4 FROM unnest($5::text[], $6::bigint[]) AS ids(id, player)
               ON CONFLICT (season_id, event_key, player) DO NOTHING`,
              [s.id, event.key, JSON.stringify(event.content), event.expiresAt ?? null, event.players.map(() => randomUUID()), event.players],
            );
          }
        }
        // A check that found nothing new, which is most of what the sync does, writes nothing
        const text = JSON.stringify(data);
        if (bump || text !== original) await tx('UPDATE seasons SET data=$1, revision=revision+$2 WHERE id=$3', [text, Number(bump), s.id]);
      });
    },
    async unreadAnnouncements(player: number): Promise<PlayerAnnouncement[]> {
      const { rows } = await query(
        `SELECT a.id, a.content, a.created_at, s.name AS season, s.slug AS season_slug,
                l.data ->> 'name' AS league, l.slug AS league_slug
         FROM announcements a JOIN seasons s ON s.id=a.season_id JOIN leagues l ON l.id=s.league
         WHERE a.player=$1 AND a.read_at IS NULL AND (a.expires_at IS NULL OR a.expires_at > now())
         ORDER BY a.created_at DESC`,
        [player],
      );
      return rows.map((row) => ({
        ...row.content, id: row.id, league: row.league, season: row.season,
        createdAt: row.created_at.toISOString(), path: '/' + row.league_slug + '/' + row.season_slug + row.content.path,
      }));
    },
    readAnnouncement(player: number, id: string) {
      return query('UPDATE announcements SET read_at=now() WHERE player=$1 AND id=$2 AND read_at IS NULL', [player, id]);
    },
    async championships(seasonId?: string) {
      const { rows } = await query(
        `SELECT s.id, s.name, s.slug, l.data ->> 'name' AS league, l.slug AS league_slug,
                coalesce(s.data -> 'championRoster', squad -> 'roster') AS roster
         FROM seasons s JOIN leagues l ON l.id=s.league
         CROSS JOIN LATERAL json_array_elements(s.data -> 'squads') AS squad
         WHERE squad ->> 'id' = s.data ->> 'champion' AND ($1::text IS NULL OR s.id=$1)
         ORDER BY s.position DESC`,
        [seasonId ?? null],
      );
      return rows.map((row) => ({
        id: String(row.id), name: String(row.name), league: String(row.league),
        leagueSlug: String(row.league_slug), path: '/' + row.league_slug + '/' + row.slug,
        roster: row.roster as number[],
      }));
    },
    // One pilot's line from every match on record, in every league
    async pilotMatches(player: number) {
      const { rows } = await query('SELECT league, season_id, won, playoff, metrics FROM match_stats WHERE player=$1', [player]);
      return rows.map((row) => ({
        league: String(row.league),
        seasonId: String(row.season_id),
        won: !!row.won,
        playoff: !!row.playoff,
        metrics: row.metrics as Record<string, number>,
      }));
    },
    // Each pilot's totals across every match on record, in one league or in all of them
    async pilotTotals(leagueId?: string) {
      const { rows } = await query(
        `SELECT s.player, i.name,
           count(DISTINCT s.season_id) AS seasons,
           count(*) AS played,
           count(*) FILTER (WHERE s.won) AS wins,
           coalesce(sum((s.metrics ->> 'kills')::numeric), 0) AS kills,
           coalesce(sum((s.metrics ->> 'deaths')::numeric), 0) AS deaths
         FROM match_stats s LEFT JOIN identities i ON i.id = s.player
         WHERE $1::text IS NULL OR s.league=$1
         GROUP BY s.player, i.name ORDER BY kills DESC, s.player`,
        [leagueId ?? null],
      );
      return rows.map((row) => ({
        player: Number(row.player),
        name: row.name as string | null,
        seasons: Number(row.seasons),
        played: Number(row.played),
        wins: Number(row.wins),
        kills: Number(row.kills),
        deaths: Number(row.deaths),
      }));
    },
    // One pilot's salary survey answers, or with no rater everyone's
    async salaryRatings(seasonId: string, rater?: number) {
      const { rows } = await query(
        `SELECT rater, pilot, rating, updated_at FROM salary_ratings
         WHERE season_id=$1 AND ($2::bigint IS NULL OR rater=$2) ORDER BY rater, pilot`,
        [seasonId, rater ?? null],
      );
      return rows.map((row) => ({
        rater: Number(row.rater),
        pilot: Number(row.pilot),
        rating: row.rating === null ? null : Number(row.rating),
        updatedAt: (row.updated_at as Date).toISOString(),
      }));
    },
    // A rating of undefined takes the answer back; null is "don't know"
    saveSalaryRatings(seasonId: string, rater: number, answers: [number, number | null | undefined][]) {
      return transaction(async (tx) => {
        // An answer, "don't know" included, settles the notice asking for one
        const answered = answers.filter(([, rating]) => rating !== undefined).map(([pilot]) => 'survey:' + pilot);
        if (answered.length) answered.push(surveyInvite);
        if (answered.length)
          await tx('DELETE FROM announcements WHERE season_id=$1 AND player=$2 AND event_key = ANY($3)', [seasonId, rater, answered]);
        for (const [pilot, rating] of answers) {
          if (rating === undefined)
            await tx('DELETE FROM salary_ratings WHERE season_id=$1 AND rater=$2 AND pilot=$3', [seasonId, rater, pilot]);
          else
            await tx(
              `INSERT INTO salary_ratings(season_id,rater,pilot,rating) VALUES($1,$2,$3,$4)
               ON CONFLICT(season_id,rater,pilot) DO UPDATE SET rating=EXCLUDED.rating, updated_at=now()
               WHERE salary_ratings.rating IS DISTINCT FROM EXCLUDED.rating`,
              [seasonId, rater, pilot, rating],
            );
        }
      });
    },
    // A rater's head-to-head picks in the order made, or with no rater everyone's
    async salaryMatchups(seasonId: string, rater?: number) {
      const { rows } = await query(
        `SELECT rater, low, high, a, pick FROM salary_matchups
         WHERE season_id=$1 AND ($2::bigint IS NULL OR rater=$2) ORDER BY rater, created_at`,
        [seasonId, rater ?? null],
      );
      return rows.map((row) => {
        const a = Number(row.a);
        return { rater: Number(row.rater), a, b: Number(row.low) === a ? Number(row.high) : Number(row.low), pick: row.pick === null ? null : Number(row.pick) };
      });
    },
    // One pick for each pair: a second press on the same pair, from a double click or a stale page, is ignored
    async saveMatchup(seasonId: string, rater: number, a: number, b: number, pick: number | null) {
      const { rowCount } = await query(
        `INSERT INTO salary_matchups(season_id,rater,low,high,a,pick) VALUES($1,$2,$3,$4,$5,$6)
         ON CONFLICT(season_id,rater,low,high) DO NOTHING`,
        [seasonId, rater, Math.min(a, b), Math.max(a, b), a, pick],
      );
      // A first pick has started the survey, so the invitation to take it is done with
      if (rowCount) await query('DELETE FROM announcements WHERE season_id=$1 AND player=$2 AND event_key=$3', [seasonId, rater, surveyInvite]);
      return rowCount > 0;
    },
    // A test run removes its own schema when it is done.
    async close({ drop = false } = {}) {
      if (drop && schema) await query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
      await pool.end();
    },
  };
}

export type Store = Awaited<ReturnType<typeof openStore>>;
