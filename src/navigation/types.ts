import type { EventRole } from '../lib/events';

export type RootStackParamList = {
  Welcome: undefined;
  SignIn: undefined;
  SignUp: undefined;
  Home: undefined;
  Profile: undefined;
  Friends: undefined;
  CreateEvent: undefined;
  JoinEvent: undefined;
  JoinRole: { token?: string; code?: string; role?: EventRole; autoJoin?: boolean };
  EventDetails: { eventId: string; showInviteRole?: EventRole };
  DrinkRequest: { eventId: string; eventTitle: string };
  EventWrapped: { eventId: string };
  EventGallery: { eventId: string; eventTitle: string; canUpload: boolean };
  EventCamera: { eventId: string };
};
