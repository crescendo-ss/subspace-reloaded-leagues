import { actorFor, route } from '@/src/http';
import { database } from '@/src/runtime';
import { need } from '@/src/league';

export const GET = route(async (req) => {
  const actor = await actorFor(req);
  need(actor, 'Sign in to see notifications.', 401);
  return Response.json(await (await database()).unreadAnnouncements(actor.id));
});
