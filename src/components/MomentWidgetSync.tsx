import { useEffect } from 'react';
import { AppState } from 'react-native';
import { clearMomentWidget, syncMomentWidget } from '../lib/momentWidget';
import { Notifications } from '../lib/notifications';

export function MomentWidgetSync({ userId }: { userId: string | null }) {
  useEffect(() => {
    let active = true;
    void clearMomentWidget().then(() => { if (active && userId) void syncMomentWidget(true).catch(() => undefined); }).catch(() => undefined);
    if (!userId) return;
    const subscription = AppState.addEventListener('change', (state) => { if (active && state === 'active') void syncMomentWidget().catch(() => undefined); });
    const push = Notifications?.addNotificationReceivedListener((notification) => {
      const kind = notification.request.content.data?.notificationKind;
      if (kind === 'moment-post' || kind === 'moment-reaction') void syncMomentWidget().catch(() => undefined);
    });
    return () => { active = false; subscription.remove(); push?.remove(); void clearMomentWidget().catch(() => undefined); };
  }, [userId]);
  return null;
}
