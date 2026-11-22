import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { clearMomentWidget, syncMomentWidget } from '../lib/momentWidget';
import { Notifications } from '../lib/notifications';

/**
 * Keeps the native home-screen widget in step with the signed-in account.
 * The widget refreshes itself in the background; this connects it on login,
 * signs it out on logout or account switch, and nudges a refresh on foreground
 * and on Moments pushes. It never wipes a working widget on a plain app launch.
 */
export function MomentWidgetSync({ userId }: { userId: string | null }) {
  const previous = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    const before = previous.current;
    previous.current = userId;
    let active = true;
    // Mounted signed-out, logged out, or switched accounts: show the signed-out state first.
    const reset = !userId || (before !== undefined && before !== null && before !== userId);
    const start = reset ? clearMomentWidget().catch(() => undefined) : Promise.resolve();
    if (userId) void start.then(() => { if (active) void syncMomentWidget(before !== undefined && before !== userId).catch(() => undefined); });
    if (!userId) return () => { active = false; };
    const subscription = AppState.addEventListener('change', (state) => { if (active && state === 'active') void syncMomentWidget().catch(() => undefined); });
    const push = Notifications?.addNotificationReceivedListener((notification) => {
      const kind = notification.request.content.data?.notificationKind;
      if (kind === 'moment-post' || kind === 'moment-reaction') void syncMomentWidget().catch(() => undefined);
    });
    return () => { active = false; subscription.remove(); push?.remove(); };
  }, [userId]);
  return null;
}
