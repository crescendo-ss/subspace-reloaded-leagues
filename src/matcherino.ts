// A season's prize pool can be crowdfunded on Matcherino, which holds the money until it is paid out. The
// site shows the pot as it stands, read from the API Matcherino's own tournament page uses. That API is not
// documented, so anything unexpected in an answer means no pot is shown rather than a wrong one.

export interface PrizePool {
  // Both in cents, as Matcherino keeps them: the pot so far, and the goal the organiser set (0 for none)
  pot: number;
  goal: number;
  url: string;
}

export const tournamentUrl = (id: number) => 'https://matcherino.com/tournaments/' + id;

// An operator names a tournament by its ID or pastes its address: matcherino.com/tournaments/228433
export function tournamentId(input: string): number | null {
  const id = Number(/^\s*(?:(?:https?:\/\/)?(?:www\.)?matcherino\.com\/tournaments\/)?(\d{1,12})\/?(?:[?#].*)?\s*$/i.exec(input)?.[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

const cents = (n: unknown) => (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null);

// Asked at most once a minute however many people load the page; a slow or failing Matcherino leaves the pot out
export async function prizePool(id: number): Promise<PrizePool | null> {
  try {
    const response = await fetch('https://api.matcherino.com/__api/bounties/findById?id=' + id, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(3000),
      next: { revalidate: 60 },
    });
    if (!response.ok) return null;
    const body = (await response.json())?.body;
    const pot = cents(body?.balance);
    const goal = cents(body?.meta?.goal) ?? 0;
    if (body?.id !== id || body.isDeleted || pot === null) return null;
    return { pot, goal, url: tournamentUrl(id) };
  } catch {
    return null;
  }
}

// $50, $1,000, $12.50: whole dollars without the cents
export function dollars(amount: number) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: amount % 100 ? 2 : 0 }).format(amount / 100);
}
