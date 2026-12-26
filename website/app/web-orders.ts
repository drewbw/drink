import type { DrinkStrength } from './bar-menu';

export type WebDrink = { name: string; alcohol: string | null; mixer: string | null; mixer2?: string | null; strength: DrinkStrength };
/** `glass` is the guest's short/tall pick for a built drink; cocktails leave it out and get the house glass. */
export type OrderOptions = { ice: boolean; fulfilment: 'pickup' | 'delivery'; notes: string; glass?: 'rocks' | 'highball' };
export function orderArguments(eventId: string, drink: WebDrink, options: OrderOptions, key: string) {
  const beer = drink.alcohol?.toLowerCase() === 'beer' && !drink.mixer;
  const ratio = drink.alcohol && drink.mixer ? (drink.strength === 'strong' ? '1:2' : drink.strength === 'light' ? '1:6' : '1:4') : drink.alcohol ? '1:0' : '0:1';
  return {
    target_event_id: eventId, target_preset_id: null, requested_name: drink.name,
    requested_alcohol: drink.alcohol ?? '', requested_mixer: drink.mixer ?? '', requested_strength: drink.strength,
    requested_notes: [`Serve: ${options.ice && !beer ? 'regular' : 'none'} ice | ${beer ? 'auto' : options.glass ?? 'auto'} glass | ${ratio}`, options.notes.trim()].filter(Boolean).join('\n'),
    requested_for: '', requested_unassigned: false, client_order_key: key,
    requested_fulfilment: options.fulfilment, requested_ratio: ratio, requested_volume_ml: 250,
    // Only sent when there is one, so a single-mixer order is the same payload as before.
    ...(drink.mixer && drink.mixer2?.trim() ? { requested_mixer_2: drink.mixer2.trim() } : {}),
  };
}
export type WebTicket = { request_id: string; drink_name: string; request_status: 'assigned' | 'completed' | 'cancelled'; fulfilment_mode: 'pickup' | 'delivery'; assigned_bartender_name: string; created_at: string };
export function ticketStatus(ticket: WebTicket) {
  return ticket.request_status === 'cancelled' ? 'Cancelled' : ticket.request_status === 'completed'
    ? ticket.fulfilment_mode === 'pickup' ? 'Ready to collect' : 'Delivered' : 'With the bar';
}
