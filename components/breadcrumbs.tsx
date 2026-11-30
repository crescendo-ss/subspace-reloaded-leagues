import { absoluteUrl, jsonLd } from '@/app/seo';

type Crumb = readonly [name: string, path: string];

export function Breadcrumbs({ items }: { items: readonly Crumb[] }) {
  const trail: readonly Crumb[] = [['Leagues', '/'], ...items];
  return <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map(([name, path], index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name,
      item: absoluteUrl(path),
    })),
  })} />;
}

export function SeasonBreadcrumbs({ season, items = [] }: {
  season: { name: string; leagueName: string; leagueSlug: string; base: string };
  items?: readonly Crumb[];
}) {
  return <Breadcrumbs items={[[season.leagueName, '/' + season.leagueSlug], [season.name, season.base], ...items]} />;
}
