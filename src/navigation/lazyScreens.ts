import { AppState } from 'react-native';

/**
 * Every screen except the first ones shown (Home, Welcome, sign in) is loaded when it is first needed, not at launch.
 * Loading them all up front put about 200 extra modules, including the whole recipe library, ahead of the first frame.
 * `warmScreens` then loads them one at a time in the quiet moments after launch, so a first open is still instant.
 */
export const lazyScreens = {
  PriceMarket: () => (require('../screens/PriceMarketScreen') as typeof import('../screens/PriceMarketScreen')).PriceMarketScreen,
  PriceHistory: () => (require('../screens/PriceHistoryScreen') as typeof import('../screens/PriceHistoryScreen')).PriceHistoryScreen,
  Moments: () => (require('../screens/MomentsScreen') as typeof import('../screens/MomentsScreen')).MomentsScreen,
  MyBar: () => (require('../screens/MyBarScreen') as typeof import('../screens/MyBarScreen')).MyBarScreen,
  Cocktail: () => (require('../screens/CocktailScreen') as typeof import('../screens/CocktailScreen')).CocktailScreen,
  Recipes: () => (require('../screens/RecipesScreen') as typeof import('../screens/RecipesScreen')).RecipesScreen,
  BarShelf: () => (require('../screens/BarShelfScreen') as typeof import('../screens/BarShelfScreen')).BarShelfScreen,
  Shopping: () => (require('../screens/ShoppingScreen') as typeof import('../screens/ShoppingScreen')).ShoppingScreen,
  MomentCamera: () => (require('../screens/MomentCameraScreen') as typeof import('../screens/MomentCameraScreen')).MomentCameraScreen,
  Profile: () => (require('../screens/ProfileScreen') as typeof import('../screens/ProfileScreen')).ProfileScreen,
  Settings: () => (require('../screens/SettingsScreen') as typeof import('../screens/SettingsScreen')).SettingsScreen,
  Guide: () => (require('../screens/GuideScreen') as typeof import('../screens/GuideScreen')).GuideScreen,
  Platinum: () => (require('../screens/PlatinumScreen') as typeof import('../screens/PlatinumScreen')).PlatinumScreen,
  Leaderboard: () => (require('../screens/LeaderboardScreen') as typeof import('../screens/LeaderboardScreen')).LeaderboardScreen,
  Friends: () => (require('../screens/FriendsScreen') as typeof import('../screens/FriendsScreen')).FriendsScreen,
  EventHistory: () => (require('../screens/EventHistoryScreen') as typeof import('../screens/EventHistoryScreen')).EventHistoryScreen,
  CreateEvent: () => (require('../screens/CreateEventScreen') as typeof import('../screens/CreateEventScreen')).CreateEventScreen,
  JoinEvent: () => (require('../screens/JoinEventScreen') as typeof import('../screens/JoinEventScreen')).JoinEventScreen,
  JoinRole: () => (require('../screens/JoinRoleScreen') as typeof import('../screens/JoinRoleScreen')).JoinRoleScreen,
  EventDetails: () => (require('../screens/EventDetailsScreen') as typeof import('../screens/EventDetailsScreen')).EventDetailsScreen,
  DrinkRequest: () => (require('../screens/DrinkRequestScreen') as typeof import('../screens/DrinkRequestScreen')).DrinkRequestScreen,
  BarStock: () => (require('../screens/BarStockScreen') as typeof import('../screens/BarStockScreen')).BarStockScreen,
  BarScan: () => (require('../screens/BarScanScreen') as typeof import('../screens/BarScanScreen')).BarScanScreen,
  PartyGames: () => (require('../screens/PartyGamesScreen') as typeof import('../screens/PartyGamesScreen')).PartyGamesScreen,
  ChaseGame: () => (require('../screens/ChaseGameScreen') as typeof import('../screens/ChaseGameScreen')).ChaseGameScreen,
  EventWrapped: () => (require('../screens/EventWrappedScreen') as typeof import('../screens/EventWrappedScreen')).EventWrappedScreen,
  Recap: () => (require('../screens/RecapScreen') as typeof import('../screens/RecapScreen')).RecapScreen,
  CrashPad: () => (require('../screens/CrashPadScreen') as typeof import('../screens/CrashPadScreen')).CrashPadScreen,
  EventCamera: () => (require('../screens/EventCameraScreen') as typeof import('../screens/EventCameraScreen')).EventCameraScreen,
};
export type LazyScreen = keyof typeof lazyScreens;

// Most-opened first.
const WARM_ORDER: LazyScreen[] = ['EventDetails', 'Profile', 'DrinkRequest', 'CreateEvent', 'JoinEvent', 'JoinRole', 'Moments', 'MyBar', 'Cocktail', 'Recipes', 'Friends', 'Settings', 'MomentCamera', 'EventCamera', 'BarStock', 'BarShelf', 'Shopping', 'Leaderboard', 'EventHistory', 'Platinum', 'Guide', 'PartyGames', 'ChaseGame', 'EventWrapped', 'CrashPad', 'BarScan', 'PriceMarket', 'PriceHistory', 'Recap'];
const WARM_START_MS = 2500;
const WARM_GAP_MS = 150;
let warming = false;

/** Loads the remaining screens in the background, one per pause, so no single step is long enough to drop a frame. */
export function warmScreens() {
  if (warming) return;
  warming = true;
  let index = 0;
  const next = () => {
    if (index >= WARM_ORDER.length) return;
    // Not while the app is in the background: pick up again when it returns.
    if (AppState.currentState !== 'active') { setTimeout(next, 2000); return; }
    try { lazyScreens[WARM_ORDER[index]](); } catch { /* It loads (and reports) when it is opened instead. */ }
    index += 1;
    setTimeout(next, WARM_GAP_MS);
  };
  setTimeout(next, WARM_START_MS);
}
