import type { EventRole } from '../lib/events';

export type RootStackParamList = {
  Welcome: undefined;
  SignIn: undefined;
  SignUp: undefined;
  Home: undefined;
  Profile: { profileId?: string } | undefined;
  Settings: undefined;
  Friends: undefined;
  EventHistory: undefined;
  CreateEvent: undefined;
  JoinEvent: undefined;
  JoinRole: { token?: string; code?: string; role?: EventRole; autoJoin?: boolean };
  EventDetails: { eventId: string; showInviteRole?: EventRole; openTab?: 'overview' | 'orders' | 'gallery' | 'top'; galleryRefreshKey?: number };
  DrinkRequest: { eventId: string; eventTitle: string; fullMenu?: boolean };
  BarStock: { eventId: string; eventTitle: string };
  EventWrapped: { eventId: string };
  EventGallery: { eventId: string; eventTitle: string; canUpload: boolean };
  EventCamera: { eventId: string };
};
