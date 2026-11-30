import type { Metadata } from 'next';
import { loadLeagueHome, loadLeaguePage, type LeaguePage } from './data';
import { configuration } from '@/src/runtime';
import { hasSearchContent } from '@/src/sections';

const shareImage = {
  url: '/images/hero.webp',
  width: 1920,
  height: 739,
  alt: 'Spacecraft and a planet in the Subspace Reloaded Leagues artwork',
};

export const searchIndexingEnabled = () => !configuration().demo && process.env.NODE_ENV === 'production';
export const absoluteUrl = (path: string) => new URL(path, configuration().origin).href;

export function seasonName(s: { name: string; leagueName: string }) {
  return s.name.toLowerCase().includes(s.leagueName.toLowerCase()) ? s.name : s.leagueName + ' ' + s.name;
}

// What search engines and link previews are told about a page: its title, a sentence about it, and its one
// permanent address.
export function pageMetadata(title: string, description: string, canonical: string): Metadata {
  const siteName = configuration().name;
  return {
    title: { absolute: title === siteName ? title : title + ' · ' + siteName },
    description,
    alternates: { canonical },
    openGraph: { type: 'website', siteName, title, description, url: canonical, images: [shareImage] },
    twitter: { card: 'summary_large_image', title, description, images: [shareImage] },
  };
}
type SeasonData = Awaited<ReturnType<typeof loadLeaguePage>>;
type LeagueData = Awaited<ReturnType<typeof loadLeagueHome>>;
const text = <T,>(value: string | ((data: T) => string), data: T) => (typeof value === 'function' ? value(data) : value);

export async function seasonMetadata(
  props: LeaguePage,
  section: string,
  title: string | ((data: SeasonData) => string),
  describe: (data: SeasonData) => string,
): Promise<Metadata> {
  const data = await loadLeaguePage(props, section);
  const { season: s, squad, match } = data;
  const path = [s.base, section, squad?.slug, match?.number].filter((part) => part !== undefined && part !== '').join('/');
  const heading = text(title, data) + ' · ' + seasonName(s);
  return {
    ...pageMetadata(heading, describe(data), path),
    ...(!hasSearchContent(s, section) && { robots: { index: false, follow: searchIndexingEnabled() } }),
  };
}
export async function leagueMetadata(
  params: Promise<{ league: string }>,
  section: string,
  title: string | ((data: LeagueData) => string),
  describe: (data: LeagueData) => string,
): Promise<Metadata> {
  const data = await loadLeagueHome(params);
  const heading = text(title, data);
  const contextualTitle = heading === data.league.name ? heading : heading + ' · ' + data.league.name;
  const hasContent = section === 'seasons' ? data.seasons.length > 0
    : section === 'champions' ? data.seasons.some((season) => season.over)
    : true;
  return {
    ...pageMetadata(contextualTitle, describe(data), '/' + data.league.slug + (section ? '/' + section : '')),
    ...(!hasContent && { robots: { index: false, follow: searchIndexingEnabled() } }),
  };
}
// Pages for signed-in work, which have nothing for a search result to show
export const noIndex: Metadata = { robots: { index: false, follow: false } };
// Structured data, written so that nothing in it can close the script element early
export const jsonLd = (data: object) => ({ __html: JSON.stringify(data).replace(/</g, '\\u003c') });
