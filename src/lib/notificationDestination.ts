export type NotificationDestination =
  | { screen: 'PriceMarket'; productId: string }
  | { screen: 'Moments'; postId?: string; mode?: 'friends' | 'mine'; comments?: boolean; commentId?: string }
  | { screen: 'Home' | 'Friends' }
  | { screen: 'EventDetails'; eventId: string; openTab?: 'orders' | 'stock'; notificationRequestId?: string }
  | { screen: 'EventWrapped'; eventId: string }
  | { screen: 'CrashPad'; eventId: string }
  | { screen: 'ChaseGame'; eventId: string }
  | { screen: 'DrinkRequest'; eventId: string; eventTitle: string; roundId: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Resolve only app routes; notification data must never open an arbitrary URL. */
export function getNotificationDestination(data: Record<string, unknown>): NotificationDestination | null {
  if (data.notificationKind === 'price-drop' || data.screen === 'PriceMarket') {
    if (typeof data.productId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.productId)) return null;
    return { screen: 'PriceMarket', productId: data.productId };
  }
  // Direct messages were removed: a leftover message alert just opens the app.
  if (data.screen === 'Chat' || data.notificationKind === 'direct-message') return null;
  if (data.screen === 'Moments' || data.notificationKind === 'moment-post' || data.notificationKind === 'moment-reaction' || data.notificationKind === 'moment-comment') {
    const mode = data.notificationKind === 'moment-reaction' || (data.notificationKind === 'moment-comment' && data.ownPost === true) ? 'mine' : 'friends';
    // Without a valid post id, still open Moments (on "mine" for reactions) instead of nothing.
    if (typeof data.postId !== 'string' || !UUID.test(data.postId)) return { screen: 'Moments', mode };
    // Comment alerts open the moment with its comments showing (and the comment itself, when it's still there).
    if (data.comments === true || data.notificationKind === 'moment-comment') {
      return { screen: 'Moments', postId: data.postId, mode, comments: true, ...(typeof data.commentId === 'string' && UUID.test(data.commentId) ? { commentId: data.commentId } : {}) };
    }
    return { screen: 'Moments', postId: data.postId, mode };
  }
  if (String(data.notificationKind).startsWith('outing-')) return null;
  // Pending bartender invitations need the acceptance dialog on Home first.
  if (data.screen === 'Home' || data.screen === 'Friends') return { screen: data.screen };
  const eventId = data.eventId;
  if (typeof eventId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(eventId)) return null;
  if (data.notificationKind === 'bartender-round' && typeof data.roundId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.roundId)) return { screen: 'DrinkRequest', eventId, roundId: data.roundId, eventTitle: typeof data.eventTitle === 'string' ? data.eventTitle.slice(0, 120) : 'Event bar' };
  if (String(data.notificationKind).startsWith('stay-') || data.screen === 'CrashPad') return { screen: 'CrashPad', eventId };
  if (data.notificationKind === 'chase-alert' || data.screen === 'ChaseGame') return { screen: 'ChaseGame', eventId };
  if (data.notificationKind === 'event-ended' || data.screen === 'EventWrapped') return { screen: 'EventWrapped', eventId };

  if (data.notificationKind === 'stock-empty') return { screen: 'EventDetails', eventId, openTab: 'stock' };
  if (data.notificationKind === 'new-order' || data.notificationKind === 'drink-ready' || data.notificationKind === 'nudge') return { screen: 'EventDetails', eventId, openTab: 'orders', notificationRequestId: typeof data.requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.requestId) ? data.requestId : undefined };
  return { screen: 'EventDetails', eventId };
}
