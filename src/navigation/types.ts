import type { EventRole } from '../lib/events';

export type RootStackParamList = {
  Welcome: undefined;
  SignIn: undefined;
  SignUp: undefined;
  Home: undefined;
  MyBar: { swipe?: boolean } | undefined;
  Cocktail: { key: string };
  Recipes: { craving?: string; saved?: boolean; ready?: boolean; search?: boolean; query?: string; using?: string; category?: import('../lib/cocktails').DrinkCategory } | undefined;
  BarShelf: undefined;
  Shopping: undefined;
  PriceMarket: { productId?: string; editMonitor?: boolean; requestKey?: number } | undefined;
  PriceHistory: { productId: string };
  Moments: { postId?: string; mode?: 'feed' | 'library' | 'friends' | 'everyone' | 'mine' | 'archive'; refreshKey?: number; comments?: boolean; commentId?: string } | undefined;
  MomentCamera: { pick?: boolean; shared?: { uri: string; kind: 'photo' | 'video'; mimeType?: string } } | undefined;
  Profile: { profileId?: string } | undefined;
  /** `focus`: open scrolled to that setting. */
  Settings: { focus?: 'music' } | undefined;
  Guide: undefined;
  Platinum: undefined;
  Leaderboard: undefined;
  Friends: { profileId: string; displayName: string } | undefined;
  EventHistory: undefined;
  CreateEvent: undefined;
  JoinEvent: undefined;
  JoinRole: { token?: string; code?: string; role?: EventRole; autoJoin?: boolean };
  EventDetails: { eventId: string; showInviteRole?: EventRole; openTab?: 'overview' | 'orders' | 'gallery' | 'top' | 'stock'; galleryRefreshKey?: number; notificationRequestId?: string; /** The event's name, when the opener already has it: shown on the page while it loads. */ previewTitle?: string };
  DrinkRequest: { eventId: string; eventTitle: string; fullMenu?: boolean; roundId?: string };
  BarStock: { eventId: string; eventTitle: string };
  BarScan: { eventId: string; autoQuantity: boolean };
  EventWrapped: { eventId: string };
  Recap: { year?: number } | undefined;
  CrashPad: { eventId: string; edit?: boolean };
  EventCamera: { eventId: string };
  PartyGames: { eventId: string; eventTitle: string };
  ChaseGame: { eventId: string; eventTitle: string };
};
