import type { EventRole } from '../lib/events';

export type RootStackParamList = {
  Welcome: undefined;
  SignIn: undefined;
  SignUp: undefined;
  Home: undefined;
  Chats: { swipe?: boolean } | undefined;
  Chat: { peerId: string; replyMoment?: import('../lib/chat').ReplyMoment };
  PriceMarket: { productId?: string; editMonitor?: boolean; requestKey?: number } | undefined;
  PriceHistory: { productId: string };
  Moments: { postId?: string; mode?: 'feed' | 'library' | 'friends' | 'everyone' | 'mine' | 'archive'; refreshKey?: number } | undefined;
  MomentCamera: { pick?: boolean; shared?: { uri: string; kind: 'photo' | 'video'; mimeType?: string } } | undefined;
  Profile: { profileId?: string } | undefined;
  Settings: undefined;
  Guide: undefined;
  Friends: { profileId: string; displayName: string } | undefined;
  EventHistory: undefined;
  CreateEvent: undefined;
  JoinEvent: undefined;
  JoinRole: { token?: string; code?: string; role?: EventRole; autoJoin?: boolean };
  EventDetails: { eventId: string; showInviteRole?: EventRole; openTab?: 'overview' | 'orders' | 'gallery' | 'top' | 'stock'; galleryRefreshKey?: number; notificationRequestId?: string };
  DrinkRequest: { eventId: string; eventTitle: string; fullMenu?: boolean; roundId?: string };
  BarStock: { eventId: string; eventTitle: string };
  EventWrapped: { eventId: string };
  CrashPad: { eventId: string; edit?: boolean };
  EventCamera: { eventId: string };
  PartyGames: { eventId: string; eventTitle: string };
};
