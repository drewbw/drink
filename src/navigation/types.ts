import type { EventRole } from '../lib/events';

export type RootStackParamList = {
  Welcome: undefined;
  SignIn: undefined;
  SignUp: undefined;
  Home: undefined;
  Profile: { profileId?: string } | undefined;
  Settings: undefined;
  Friends: { profileId: string; displayName: string } | undefined;
  EventHistory: undefined;
  CreateEvent: undefined;
  JoinEvent: undefined;
  JoinRole: { token?: string; code?: string; role?: EventRole; autoJoin?: boolean };
  EventDetails: { outingTab?: 'overview' | 'location' | 'chat' | 'photos'; eventId: string; showInviteRole?: EventRole; openTab?: 'overview' | 'orders' | 'gallery' | 'top' | 'stock'; galleryRefreshKey?: number; notificationRequestId?: string };
  DrinkRequest: { eventId: string; eventTitle: string; fullMenu?: boolean; roundId?: string };
  BarStock: { eventId: string; eventTitle: string };
  EventWrapped: { eventId: string };
  EventCamera: { eventId: string };
};
