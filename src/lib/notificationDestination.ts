export type NotificationDestination =
  | { screen: 'Home' | 'Friends' }
  | { screen: 'EventDetails'; eventId: string; openTab?: 'orders' | 'stock'; outingTab?: 'overview' | 'location' | 'chat' | 'photos'; notificationRequestId?: string }
  | { screen: 'EventWrapped'; eventId: string }
  | { screen: 'DrinkRequest'; eventId: string; eventTitle: string; roundId: string };

/** Resolve only app routes; notification data must never open an arbitrary URL. */
export function getNotificationDestination(data: Record<string, unknown>): NotificationDestination | null {
  // Pending bartender invitations need the acceptance dialog on Home first.
  if (data.screen === 'Home' || data.screen === 'Friends') return { screen: data.screen };
  const eventId = data.eventId;
  if (typeof eventId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(eventId)) return null;
  if (data.notificationKind === 'bartender-round' && typeof data.roundId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.roundId)) return { screen: 'DrinkRequest', eventId, roundId: data.roundId, eventTitle: typeof data.eventTitle === 'string' ? data.eventTitle.slice(0, 120) : 'Event bar' };
  if (data.notificationKind === 'event-ended' || data.screen === 'EventWrapped') return { screen: 'EventWrapped', eventId };
  if (['outing-chat','outing-plan','outing-late'].includes(String(data.notificationKind))) return { screen: 'EventDetails', eventId, outingTab: data.notificationKind === 'outing-chat' ? 'chat' : data.notificationKind === 'outing-late' ? 'location' : 'overview' };
  if (data.notificationKind === 'stock-empty') return { screen: 'EventDetails', eventId, openTab: 'stock' };
  if (data.notificationKind === 'new-order' || data.notificationKind === 'drink-ready' || data.notificationKind === 'nudge') return { screen: 'EventDetails', eventId, openTab: 'orders', notificationRequestId: typeof data.requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.requestId) ? data.requestId : undefined };
  return { screen: 'EventDetails', eventId };
}
