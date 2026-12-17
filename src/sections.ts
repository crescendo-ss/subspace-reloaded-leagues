import type { Season } from './types.ts';

// The pages of a season, in one place. The tab row, the season picker, the sitemap and the list of names
// a season may not take all read this, so a new page is one entry and a folder under app/[league]/[seasonId].
// test/commands.test.js checks the folders and this list agree.
//   tab      it has a tab of its own, in this order
//   sitemap  it is a public page worth listing for search engines
//   under    a page reached from another, whose tab stays lit while it is open
export type SeasonSection = { route: string; label: string; tab?: boolean; sitemap?: boolean; under?: string };
export const seasonSections: SeasonSection[] = [
  { route: 'schedule', label: 'Schedule', tab: true, sitemap: true },
  { route: 'standings', label: 'Standings', tab: true, sitemap: true },
  { route: 'squads', label: 'Squads', tab: true, sitemap: true },
  { route: 'draft', label: 'Draft room', tab: true, sitemap: true },
  { route: 'playoffs', label: 'Playoffs', tab: true, sitemap: true },
  { route: 'stats', label: 'Statistics', tab: true, sitemap: true },
  { route: 'matches', label: 'Match', under: 'schedule' },
  { route: 'mock', label: 'Mock draft', under: 'draft' },
  { route: 'salaries', label: 'Salary survey', under: 'draft' },
  { route: 'manage', label: 'Manage season' },
];
// The tab a page lights: its own, or the one it is reached from
export const tabOf = (route: string) => seasonSections.find((section) => section.route === route)?.under ?? route;

// Preseason placeholders stay accessible in the site's tabs and become indexable as the season fills out.
type SearchSeason = Pick<Season, 'picks' | 'draft' | 'draftAt' | 'draftFinished' | 'champion' | 'closed'> & {
  squads: readonly unknown[];
  matches: readonly { result: { players: readonly unknown[] } | null }[];
};
export function hasSearchContent(s: SearchSeason, section: string) {
  switch (section) {
    case 'schedule':
      return s.matches.length > 0;
    case 'standings':
    case 'squads':
      return s.squads.length > 0;
    case 'draft':
      return !!s.draft || s.picks.length > 0 ||
        (!!s.draftAt && !s.draftFinished && !s.champion && !s.closed && !s.matches.length);
    case 'stats':
      return s.matches.some((match) => match.result?.players.length);
    // The playoffs page also carries the season's rules during signups.
    default:
      return true;
  }
}
