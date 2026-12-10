import { supabase } from './supabase';
import { withTimeout } from './network';

/**
 * A poll sticker as it's being made (and saved with the draft). Position is the sticker's centre, 0-1 of the media;
 * `scale` is the pinch (0.5-2) and `rotation` the twist, in radians.
 */
export type MomentPollDraft = { question: string; options: string[]; x: number; y: number; style: PollStyle; scale?: number; rotation?: number; gradient?: boolean };
export type PollStyle = 'sunset' | 'ocean' | 'lime' | 'mono';

/** A published poll as a viewer sees it. `counts` only arrive once you've voted (or on your own poll). */
export type MomentPoll = {
  question: string;
  options: string[];
  x: number;
  y: number;
  style: PollStyle;
  scale: number;
  rotation: number;
  gradient: boolean;
  mine: boolean;
  my_vote: number | null;
  total: number;
  counts: number[] | null;
  voters: { id: string; name: string; avatar_url: string | null; choice: number }[] | null;
};

export const POLL_QUESTION_MAX = 80;
export const POLL_OPTION_MAX = 40;

async function pollAction<T>(operation: string, payload: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Moments is unavailable.');
  const { data, error } = await withTimeout(supabase.rpc('moment_poll_api', { operation, payload }), 15_000);
  if (error) throw new Error(error.message);
  return data as T;
}

/** Puts the poll on a draft moment (before it's published). */
export const attachMomentPoll = (id: string, poll: MomentPollDraft | null) => pollAction('attach', { id, poll });

/** The polls on these moments, by moment id (moments without one are left out). */
export async function getMomentPolls(ids: string[]) {
  if (!ids.length) return {} as Record<string, MomentPoll>;
  return pollAction<Record<string, MomentPoll>>('get', { ids: ids.slice(0, 40) });
}

/** Votes, or changes your vote, and hands back the poll with its results. */
export const voteMomentPoll = (id: string, choice: number) => pollAction<MomentPoll>('vote', { id, choice });

/** A poll is ready to post once it has a question and at least two answers. */
export const pollReady = (poll: Pick<MomentPollDraft, 'question' | 'options'>) =>
  poll.question.trim().length > 0 && poll.options.filter((option) => option.trim()).length >= 2;
