export type NotificationDestination =
  | { screen: 'Home' | 'Friends' }
  | { screen: 'EventDetails'; eventId: string; openTab?: 'orders' | 'stock'; notificationRequestId?: string }
  | { screen: 'EventWrapped'; eventId: string };

/** Resolve only app routes; notification data must never open an arbitrary URL. */
export function getNotificationDestination(data: Record<string, unknown>): NotificationDestination | null {
  // Pending bartender invitations need the acceptance dialog on Home first.
  if (data.screen === 'Home' || data.screen === 'Friends') return { screen: data.screen };
  const eventId = data.eventId;
  if (typeof eventId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(eventId)) return null;
  if (data.notificationKind === 'event-ended' || data.screen === 'EventWrapped') return { screen: 'EventWrapped', eventId };
  if (data.notificationKind === 'stock-empty') return { screen: 'EventDetails', eventId, openTab: 'stock' };
  if (data.notificationKind === 'new-order' || data.notificationKind === 'drink-ready' || data.notificationKind === 'nudge') return { screen: 'EventDetails', eventId, openTab: 'orders', notificationRequestId: typeof data.requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.requestId) ? data.requestId : undefined };
  return { screen: 'EventDetails', eventId };
}
