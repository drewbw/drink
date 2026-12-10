import { Asset } from 'expo-asset';
import type { Moment } from './moments';

/**
 * Dev only: ten made-up moments at the top of the feed, for trying grouped moments (dots, tap through, auto advance)
 * in Expo. Nothing is written to the database. Set to false, or delete this file and its one use, when done.
 */
export const MOMENT_DEMO = __DEV__ && true;

const people = [
  { id: '00000000-0000-4000-8000-0000000000a1', name: 'Demo Sam' },
  { id: '00000000-0000-4000-8000-0000000000a2', name: 'Demo Alex' },
  { id: '00000000-0000-4000-8000-0000000000a3', name: 'Demo Jo' },
  { id: '00000000-0000-4000-8000-0000000000a4', name: 'Demo Riley' },
];
// [person, minutes ago]. Sam: 4 within 10 min of each other (one group). Alex: 3 (one group). Jo: 1 on its own.
// Riley: 2 posted 40 min apart, so they stay separate pages.
const plan: [number, number][] = [[0, 2], [0, 6], [0, 11], [0, 15], [1, 20], [1, 24], [1, 29], [2, 33], [3, 38], [3, 78]];
// Pictures already in the app, served by the dev server: no internet needed, so none fail to load.
const pictures = [
  require('../../assets/games/charades.png'), require('../../assets/games/quickfire.png'), require('../../assets/games/imposter.png'),
  require('../../assets/games/taboo.png'), require('../../assets/games/likely.png'), require('../../assets/games/takes.png'),
  require('../../assets/games/rather.png'), require('../../assets/games/never.png'), require('../../assets/games/mindmeld.png'),
  require('../../assets/recap/card-heat.png'),
];
const captions = ['first round 🍻', '', 'the view tho', 'ok last one', 'we made it', '', 'dance floor', 'quiet night in', 'pre drinks', ''];

export const isDemoMoment = (id: string) => id.startsWith('00000000-0000-4000-8000-00000000d');

/** Made once, so the same posts (and times) come back on every refresh instead of new copies. */
let made: Moment[] | null = null;
export function demoMoments(): Moment[] {
  if (made) return made;
  const now = Date.now();
  made = plan.map(([person, minutes], index) => {
    const image = Asset.fromModule(pictures[index]).uri;
    return {
      id: `00000000-0000-4000-8000-00000000d${String(index).padStart(3, '0')}`,
      author_id: people[person].id, author_name: people[person].name, avatar_url: null,
      kind: 'photo', media_path: `demo/${index}.jpg`, thumbnail_path: `demo/${index}-thumb.jpg`,
      caption: captions[index], preset: 'none',
      published_at: new Date(now - minutes * 60_000).toISOString(), expires_at: new Date(now + 24 * 3600_000).toISOString(),
      duration: 0, my_reaction: null, seen_at: null, is_mine: false, can_react: false, view_count: null, reaction_count: null,
      media_url: image, thumbnail_url: image, audience: 'friends',
    };
  });
  return made;
}
