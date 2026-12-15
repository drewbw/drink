import type { GameCard } from './partyLibrary';

/** Loot for each of the four targets, in card order. */
export const HEIST_LOOT = [1, 2, 3, 4] as const;
export const HEIST_PICKS = ['0', '1', '2', '3'];
export type HeistResult = { counts: Record<string, number>; winners: string[]; skipped: number; cops: string[]; picks: Record<string, string>; guarded: string[]; gains: Record<string, number> };

/** One cop for every three players. The badge moves one seat along each round. */
export function heistCops(players: readonly { id: string }[], round: number): string[] {
  const n = players.length;
  if (!n) return [];
  const count = Math.max(1, Math.floor(n / 3));
  return players.filter((_, index) => (((index - (round - 1)) % n) + n) % n < count).map(p => p.id);
}

/** Mirrors the heist branch of private.party_action. */
export function tallyHeist(players: readonly { id: string }[], ballots: Record<string, string>, round: number): HeistResult {
  const cops = heistCops(players, round);
  const picks: Record<string, string> = {};
  let skipped = 0;
  for (const player of players) { const vote = ballots[player.id]; if (HEIST_PICKS.includes(vote)) picks[player.id] = vote; else skipped++; }
  const guarded = [...new Set(cops.filter(id => picks[id]).map(id => picks[id]))].sort();
  const counts: Record<string, number> = {};
  for (const [id, pick] of Object.entries(picks)) if (!cops.includes(id)) counts[pick] = (counts[pick] ?? 0) + 1;
  const gains: Record<string, number> = {};
  for (const [id, pick] of Object.entries(picks)) {
    const loot = HEIST_LOOT[Number(pick)];
    gains[id] = cops.includes(id) ? loot * (counts[pick] ?? 0) : guarded.includes(pick) ? 0 : loot + Number(counts[pick] >= 2);
  }
  return { counts, winners: Object.keys(gains).filter(id => gains[id] > 0), skipped, cops, picks, guarded, gains };
}

const districts: [string, string, string, string, string, string][] = [
  ['High street', 'The high street', 'Corner dairy', 'Pawn shop', 'Jewellers', 'City bank'],
  ['High street', 'The shopping mall', 'Food court till', 'Phone kiosk', 'Watch boutique', 'Cash office'],
  ['High street', 'Market square', 'Flower stall', 'Bakery safe', 'Antique dealer', 'Gold exchange'],
  ['High street', 'The arcade', 'Claw machine', 'Ticket counter', 'Prize cabinet', 'Manager’s safe'],
  ['After dark', 'The casino', 'Cloakroom', 'Slot floor', 'High-roller table', 'Counting room'],
  ['After dark', 'The nightclub', 'Coat check', 'Bar till', 'VIP booth', 'Owner’s office'],
  ['After dark', 'The racecourse', 'Hot chip stand', 'Tote window', 'Members’ lounge', 'Trophy room'],
  ['After dark', 'The grand hotel', 'Minibar', 'Lost property', 'Penthouse safe', 'Hotel vault'],
  ['Culture', 'The museum', 'Gift shop', 'Dinosaur tooth', 'Crown replica', 'The real crown'],
  ['Culture', 'The art gallery', 'Postcard rack', 'Signed print', 'Bronze statue', 'The masterpiece'],
  ['Culture', 'The opera house', 'Programme stand', 'Costume jewels', 'Stradivarius', 'Box office safe'],
  ['Culture', 'The auction house', 'Catering van', 'Vintage wine', 'Rare stamps', 'Lot number one'],
  ['On the move', 'The airport', 'Duty-free perfume', 'Lost luggage', 'Currency desk', 'Diplomatic bag'],
  ['On the move', 'The harbour', 'Bait shop', 'Fish market till', 'Superyacht', 'Customs lock-up'],
  ['On the move', 'The night train', 'Snack trolley', 'Luggage rack', 'First-class cabin', 'Mail car'],
  ['On the move', 'The cruise ship', 'Buffet tips jar', 'Bingo prize', 'Captain’s safe', 'Purser’s vault'],
  ['Out of town', 'The vineyard', 'Cheese board', 'Cellar door till', 'Reserve barrel', 'Vintage cellar'],
  ['Out of town', 'The ski resort', 'Rental hut', 'Hot chocolate stand', 'Chalet safe', 'Lift pass office'],
  ['Out of town', 'The country fair', 'Raffle tin', 'Prize pumpkin', 'Show-jumping cup', 'Gate takings'],
  ['Out of town', 'The golf club', 'Ball bucket', 'Pro shop', 'Trophy cabinet', 'Members’ bar safe'],
  ['Big time', 'The mint', 'Staff vending machine', 'Coin press', 'Printing floor', 'Bullion room'],
  ['Big time', 'The film studio', 'Snack table', 'Prop room', 'Golden statuette', 'Unreleased reel'],
  ['Big time', 'The stadium', 'Pie stand', 'Merch tent', 'Signed jersey', 'Championship cup'],
  ['Big time', 'The space agency', 'Freeze-dried ice cream', 'Mission patch', 'Moon rock', 'Rocket blueprints'],
];
export const heistCards: GameCard[] = districts.map(([category, text, ...choices]) => ({ category, text, choices }));
