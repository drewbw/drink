import type { Moment } from './moments';

/** Posts from one person this close together (each to the one before it) show as one page you tap through. */
export const STORY_GAP_MS = 10 * 60_000;

export type MomentStories = {
  /** One post per page, in feed order: the group member that appears first in the feed. */
  leads: Moment[];
  /** Each page's posts, oldest first, keyed by its lead's id. Pages of one post are left out. */
  members: Map<string, Moment[]>;
};

export function groupMomentStories(posts: Moment[]): MomentStories {
  const feedIndex = new Map(posts.map((post, index) => [post.id, index]));
  const byAuthor = new Map<string, Moment[]>();
  for (const post of posts) {
    const list = byAuthor.get(post.author_id);
    if (list) list.push(post); else byAuthor.set(post.author_id, [post]);
  }
  const members = new Map<string, Moment[]>();
  const leadOf = new Map<string, string>();
  const time = (post: Moment) => Date.parse(post.published_at) || 0;
  for (const list of byAuthor.values()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => time(a) - time(b));
    let chain: Moment[] = [];
    const close = () => {
      if (chain.length > 1) {
        const lead = chain.reduce((best, post) => (feedIndex.get(post.id)! < feedIndex.get(best.id)! ? post : best));
        members.set(lead.id, chain);
        chain.forEach((post) => leadOf.set(post.id, lead.id));
      }
      chain = [];
    };
    for (const post of sorted) {
      if (chain.length && time(post) - time(chain[chain.length - 1]) > STORY_GAP_MS) close();
      chain.push(post);
    }
    close();
  }
  const leads = posts.filter((post) => { const lead = leadOf.get(post.id); return !lead || lead === post.id; });
  return { leads, members };
}

/** Where a page starts: the first post you haven't seen yet, or the first one. */
export function storyStart(members: Moment[]) {
  const unseen = members.findIndex((post) => !post.is_mine && !post.seen_at);
  return unseen < 0 ? 0 : unseen;
}
