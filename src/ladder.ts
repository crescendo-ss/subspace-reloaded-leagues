// Ladder ratings from Reloaded's 4v4 rankings, read from the data its own rankings page loads. That data is
// not a documented API: anything unexpected in it means no ladder ratings, and the salary survey then says
// so rather than guessing. It lists the top 100 qualified pilots by name, so a pilot outside them, or with
// fewer than 10 ranked matches, has no ladder rating.

export const ladderGameType = 'svs-4v4';
export const ladderUrl = 'https://subspacereloaded.com/rankings/' + ladderGameType;

// SvelteKit sends page data flattened: an array whose objects and arrays hold indexes into the same array
function unflatten(values: unknown[], index: number, depth = 0): unknown {
  if (depth > 8 || index < 0 || index >= values.length) return undefined;
  const value = values[index];
  if (Array.isArray(value)) return value.map((i) => unflatten(values, i, depth + 1));
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, i]) => [k, unflatten(values, i as number, depth + 1)]));
  return value;
}

// Pilot names, in lower case, to their ladder rating. Null when the ladder could not be read.
export async function ladderRatings(): Promise<Map<string, number> | null> {
  try {
    const response = await fetch(ladderUrl + '/__data.json', {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
      next: { revalidate: 600 },
    });
    if (!response.ok) return null;
    const node = (await response.json())?.nodes?.find((n: { data?: unknown[] } | null) => Array.isArray(n?.data));
    const page = node && (unflatten(node.data, 0) as { board?: unknown });
    if (!page || !Array.isArray(page.board)) return null;
    const ratings = new Map<string, number>();
    for (const row of page.board as { displayName?: unknown; ordinal?: unknown }[]) {
      if (typeof row?.displayName === 'string' && typeof row.ordinal === 'number' && Number.isFinite(row.ordinal))
        ratings.set(row.displayName.toLowerCase(), row.ordinal);
    }
    return ratings.size ? ratings : null;
  } catch {
    return null;
  }
}

export const reloadedProfile = (name: string) => 'https://subspacereloaded.com/players/' + encodeURIComponent(name);
