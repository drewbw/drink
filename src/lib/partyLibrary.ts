export type GameKind = 'likely' | 'imposter' | 'never' | 'rather' | 'takes' | 'quickfire' | 'charades' | 'taboo' | 'mindmeld';
export type GameCategory = 'All games' | 'Get talking' | 'Guess & bluff' | 'Quick rounds';
export type GameCard = { text: string; category: string; choices?: string[]; forbidden?: string[] };
export const GAME_INFO = {
  likely: { title: 'Most Likely To', eyebrow: 'The group vote', description: 'The group votes. The chosen friend sips.', icon: 'people-outline', color: '#C5D3A7', min: 3, category: 'Get talking', minutes: '5–10 min', mode: 'vote', rules: 'Read the question and privately choose a player, including yourself. Everyone reveals together. Pick a winning player to earn a point. Ties count.' },
  imposter: { title: 'Imposter', eyebrow: 'Trust your instincts', description: 'Bluff the group. Make the crew sip.', icon: 'scan-outline', color: '#C6B7E1', min: 3, category: 'Guess & bluff', minutes: '5–10 min', mode: 'imposter', rules: 'Everyone sees the same word except one imposter, who only sees the category. Give a clue each without saying the word, discuss, then vote. A strict majority catches the imposter: crew earn one point each. Otherwise the imposter earns two.' },
  never: { title: 'Never Have I Ever', eyebrow: 'There is a story here', description: 'Done it? Take a sip. Tell the story if you want.', icon: 'chatbubbles-outline', color: '#E4B9AE', min: 3, category: 'Get talking', minutes: '5–10 min', mode: 'confession', rules: 'Privately answer “I have”, “I haven’t”, or skip. Only totals are revealed, never names. Share a story if you want to. No points and no pressure.' },
  rather: { title: 'Would You Rather', eyebrow: 'Choose your side', description: 'Pick a side. The smaller side sips.', icon: 'git-branch-outline', color: '#A7BDD9', min: 2, category: 'Get talking', minutes: '3–8 min', mode: 'binary', rules: 'Choose one of two options privately. Reveal the split together, then hear someone from each side make their case. There is no correct answer or score.' },
  takes: { title: 'Hot Takes', eyebrow: 'Agree to disagree', description: 'The opinions that divide a perfectly good table.', icon: 'flame-outline', color: '#DDA98D', min: 2, category: 'Get talking', minutes: '3–8 min', mode: 'binary', rules: 'Read the opinion and privately agree or disagree. Reveal together. Give each side 20 seconds to defend their take before the next round. No scores: the discussion is the game.' },
  quickfire: { title: 'Quickfire', eyebrow: 'Five seconds. Three answers.', description: 'Three answers. Five seconds to save your sip.', icon: 'timer-outline', color: '#DDD093', min: 2, category: 'Quick rounds', minutes: '3–6 min', mode: 'speed', rules: 'Players take turns. Start to reveal a category: you get three seconds to read, then five seconds to name three different things. The group decides if they count. Three valid answers earn one point. Everyone gets the same number of turns.' },
  charades: { title: 'Charades', eyebrow: 'Actions speak louder', description: 'Act it out. Get the room guessing.', icon: 'videocam-outline', color: '#B0CFC1', min: 2, category: 'Quick rounds', minutes: '5–12 min', mode: 'act', rules: 'Pass the phone to the actor. They secretly read the card and start a 60-second turn. Act without speaking or spelling. Mark each correct guess, or pass to a new card. One point per correct guess; everyone gets equal turns.' },
  taboo: { title: 'Taboo', eyebrow: 'Say it another way', description: 'Three correct guesses lets you pass the sip.', icon: 'volume-mute-outline', color: '#DBA9A0', min: 2, category: 'Quick rounds', minutes: '5–12 min', mode: 'taboo', rules: 'The clue-giver privately sees a word and five forbidden clues. Describe the word without saying it, any forbidden clue, or part of the answer. The group checks the rules. Correct guesses earn a point. Pass anything; each turn is 60 seconds.' },
  mindmeld: { title: 'Mind Meld', eyebrow: 'Get on the same wavelength', description: 'One prompt. Can you think of the same answer?', icon: 'infinite-outline', color: '#BDBFDC', min: 2, category: 'Guess & bluff', minutes: '5–10 min', mode: 'text', rules: 'Without discussing it, everyone types one short answer to the same prompt. Reveal together. Each person with your answer earns you a point. Spelling and wording must match; capitals and extra spaces don’t matter.' },
} as const;
// Keep legacy game definitions so an already-running room can finish normally.
export const GAME_KINDS: GameKind[] = ['likely','never','imposter','rather','quickfire','taboo'];
export const isAvailableGame = (kind: GameKind) => GAME_KINDS.includes(kind);
export const SIP_RULES: Partial<Record<GameKind,string>> = {
  likely: 'Most votes? Take one sip. Tied players each take one.',
  never: 'If you answered “I have”, take one sip. No names are shown on screen.',
  imposter: 'Caught: the imposter takes one sip. Escaped: each crew member takes one.',
  rather: 'The smaller side takes one sip. An even split means a sip together; a unanimous vote means nobody sips.',
  quickfire: 'Three valid answers: choose someone to take one sip. Missed it: take one yourself.',
  taboo: 'Score three or more: choose someone to take one sip. Fewer than three: take one yourself.',
};
export function gameRulesFor(kind:GameKind){return GAME_INFO[kind].rules+(SIP_RULES[kind]?` Optional sip rule: ${SIP_RULES[kind]} Any drink works. Skip the sip or the card whenever you want.`:'');}
export const GAME_CATEGORIES: GameCategory[] = ['All games', 'Get talking', 'Guess & bluff', 'Quick rounds'];
export const isPerformanceGame = (kind: GameKind) => ['speed','act','taboo'].includes(GAME_INFO[kind].mode);
export const isBinaryGame = (kind: GameKind) => kind === 'rather' || kind === 'takes';
export const turnDuration = (kind: GameKind) => kind === 'quickfire' ? 5 : 60;
export function normalisePartyAnswer(value: string) { return value.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('en'); }
