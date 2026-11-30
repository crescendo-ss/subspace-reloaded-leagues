import { hasSearchContent, seasonSections } from '@/src/sections';
import { isPilotId } from '@/src/urls';
import type { MetadataRoute } from 'next';
import { database } from '@/src/runtime';
import { absoluteUrl, searchIndexingEnabled } from './seo';

export const dynamic = 'force-dynamic';
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!searchIndexingEnabled()) return [];
  const store = await database();
  const [leagues, seasons] = await Promise.all([store.leagues(), store.list()]);
  const byLeague = Map.groupBy(seasons, (season) => season.league);
  const paths = ['/'];
  for (const league of leagues) {
    const home = '/' + league.slug;
    const history = byLeague.get(league.id) ?? [];
    const pilots = new Set<string>();
    paths.push(home);
    if (history.length) paths.push(home + '/seasons');
    if (history.some((s) => s.champion || s.closed)) paths.push(home + '/champions');
    for (const season of history) {
      const base = home + '/' + season.slug;
      paths.push(base);
      for (const section of seasonSections) {
        if (section.sitemap && hasSearchContent(season, section.route)) paths.push(base + '/' + section.route);
      }
      for (const squad of season.squads) if (squad.slug) paths.push(base + '/squads/' + squad.slug);
      for (const match of season.matches) if (match.number !== undefined) paths.push(base + '/matches/' + match.number);
      for (const id of Object.keys(season.players)) if (isPilotId(id)) pilots.add(id);
    }
    for (const id of pilots) paths.push(home + '/pilots/' + id);
  }
  const home = absoluteUrl('/');
  return paths.map((path) => ({ url: new URL(path, home).href }));
}
