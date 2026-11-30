import type { Season } from './types.ts';

export type Announcement = {
  title: string;
  detail: string;
  path: string;
  date?: string;
  deadline?: 'draft' | 'request';
};

export type PlayerAnnouncement = Announcement & { id: string; league: string; season: string; createdAt: string };

function scheduledDraft(s: Season) {
  return !s.closed && !s.champion && !s.matches?.length && !s.draft && !s.draftFinished ? s.draftAt ?? null : null;
}

function quickRequests(s: Season) {
  return (s.matches ?? []).flatMap((match) => {
    const offer = match.proposal;
    if (!offer?.expiresAt || match.result || s.closed) return [];
    const from = s.squads.find((t) => t.id === offer.by);
    const to = s.squads.find((t) => t.id === (offer.by === match.home ? match.away : match.home));
    return from && to ? [{ key: 'quick:' + offer.id, from: from.name, to: to.captain, date: offer.expiresAt, number: match.number }] : [];
  });
}

// Compare the committed season with the edited one so automatic picks and captain commands use the same feed.
export function announcementChanges(before: Season, after: Season) {
  const add: { key: string; players: number[]; content: Announcement; expiresAt?: string }[] = [];
  const remove: string[] = [];
  const pilots = Object.keys(after.players).map(Number);
  const draftAt = scheduledDraft(after);
  const oldDate = scheduledDraft(before);
  if (oldDate && oldDate !== draftAt) remove.push('draft-date');
  if (draftAt && Date.parse(draftAt) > Date.now()) {
    const players = draftAt === oldDate ? pilots.filter((id) => !Object.hasOwn(before.players ?? {}, id)) : pilots;
    add.push({
      key: 'draft-date', players,
      content: { title: 'Draft scheduled', detail: 'Check the draft room for updates.', path: '/draft', date: draftAt, deadline: 'draft' },
    });
  }
  const withdrawn = draftAt && draftAt === oldDate
    ? Object.keys(before.players ?? {}).map(Number).filter((id) => !Object.hasOwn(after.players, id))
    : [];

  if (!before.draft && after.draft && !before.draftFinished && !before.lastDraft) {
    add.push({ key: 'draft-open', players: pilots, content: { title: 'The draft is live', detail: 'Follow the picks in the draft room.', path: '/draft' } });
  }
  if (before.draft && !after.draft) remove.push('draft-open');
  if (!after.closed && !after.champion && !before.matches?.length && after.matches.some((m) => !m.series && !m.result)) {
    add.push({ key: 'season-start', players: pilots, content: { title: 'Your season is starting', detail: 'The match schedule is ready.', path: '/schedule' } });
  }
  const picks = new Set((before.picks ?? []).map((pick) => 'pick:' + pick.player + ':' + pick.squad));
  for (const pick of after.picks) {
    const key = 'pick:' + pick.player + ':' + pick.squad;
    if (picks.delete(key) || after.closed || after.champion) continue;
    const squad = after.squads.find((t) => t.id === pick.squad);
    if (squad) add.push({
      key, players: [pick.player],
      content: { title: 'You were drafted', detail: 'You’re on ' + squad.name + '.', path: '/squads/' + squad.slug },
    });
  }
  remove.push(...picks);

  const oldRequests = new Map(quickRequests(before).map((request) => [request.key, request.to]));
  for (const { key, from, to, date, number } of quickRequests(after)) {
    const previousCaptain = oldRequests.get(key);
    oldRequests.delete(key);
    if (previousCaptain === to) continue;
    if (previousCaptain !== undefined) remove.push(key);
    if (Date.parse(date) > Date.now()) add.push({
      key, players: [to], expiresAt: date,
      content: { title: 'Request to play now', detail: from + ' is ready to play your match.', path: '/matches/' + number, date, deadline: 'request' },
    });
  }
  remove.push(...oldRequests.keys());
  return { add: add.filter((event) => event.players.length), remove, withdrawn };
}
