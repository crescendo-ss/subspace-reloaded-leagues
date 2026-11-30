import type { ReactNode } from 'react';
import { loadSeason, type SeasonPage } from '@/app/data';
import { SeasonNav } from '@/components/interactive';
import { configuration } from '@/src/runtime';
import { seasonName } from '@/app/seo';
export async function generateMetadata({ params }: SeasonPage) {
  const { season } = await loadSeason(params);
  const site = configuration().name;
  const context = seasonName(season) + ' · ' + site;
  return { title: { default: context, template: '%s · ' + context } };
}
export default async function SeasonLayout({ params, children }: SeasonPage & { children: ReactNode }) {
  const { season, seasons, league } = await loadSeason(params);
  return (
    <div className="season-page">
      <header className="season-toolbar">
        <SeasonNav
          league={{ slug: league.slug, name: league.name }}
          slug={season.slug}
          seasons={seasons}
          past={season.over}
        />
      </header>
      {children}
    </div>
  );
}
