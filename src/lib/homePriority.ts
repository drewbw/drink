import type { ActivityItem } from './activity';
import type { IncomingFriendRequest } from './friends';
import type { BartenderRequest } from './invites';

export type HomePriorityItem =
  | { key: string; type: 'friend'; date: string; request: IncomingFriendRequest }
  | { key: string; type: 'bartender'; date: string; request: BartenderRequest }
  | { key: string; type: 'activity'; date: string; activity: ActivityItem };

export function homeAlertRowHeight(fontScale: number) { return Math.ceil(58 * Math.max(1, fontScale)); }
export function homeAlertCapacity(height: number, fontScale = 1) {
  return Math.max(0, Math.min(3, Math.floor(height / homeAlertRowHeight(fontScale))));
}
export function homePriorityItems(friends: IncomingFriendRequest[], bartenders: BartenderRequest[], activity: ActivityItem[]): HomePriorityItem[] {
  const items: HomePriorityItem[] = [
    ...friends.map((request): HomePriorityItem => ({ key: `friend:${request.friendship_id}`, type: 'friend', date: request.created_at, request })),
    ...bartenders.map((request): HomePriorityItem => ({ key: `bartender:${request.request_id}`, type: 'bartender', date: request.created_at, request })),
    ...activity.filter((item) => !item.read_at && (item.kind.startsWith('outing-') || item.kind === 'event-access' || item.kind === 'event-invite' && item.data.screen !== 'Home' && !item.data.inviteRequestId))
      .map((item): HomePriorityItem => ({ key: `activity:${item.id}`, type: 'activity', date: item.created_at, activity: item })),
  ];
  return [...new Map(items.map((item) => [item.key, item])).values()].sort((a, b) =>
    Number(a.type === 'activity') - Number(b.type === 'activity') || (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0) || a.key.localeCompare(b.key));
}
