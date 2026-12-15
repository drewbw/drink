import { likelyLight, neverLight, secretWords } from './partyContent';
import { likelySocial, neverSocial, ratherSocial, quickfireSocial } from './partySocialDeck';
import { takeStatements } from './partyOpinions';
import { mindmeldPrompts } from './partyMindMeld';
import { charadesCards, wordplayCards } from './partyWordplay';
import { heistCards } from './partyHeist';
import { type GameCard, type GameKind, normalisePartyAnswer } from './partyLibrary';

function unique(cards: GameCard[]): GameCard[] {
  const seen = new Set<string>();
  return cards.filter(card => { const key=normalisePartyAnswer(card.text); if(seen.has(key))return false; seen.add(key); return true; });
}
export const PARTY_CATALOGUE: Record<GameKind, GameCard[]> = {
  likely: unique([...likelyLight.map(text => ({ text, category: 'The group' })), ...likelySocial]),
  never: unique([...neverLight.map(text => ({ text, category: 'Your stories' })), ...neverSocial]),
  imposter: unique([...secretWords.map(([category,text]) => ({ category,text })), ...wordplayCards.map(({text,category}) => ({text,category}))]),
  rather: ratherSocial.map(card => { const choices=card.text.split(' | '); return { ...card, text:`${choices[0]} or ${choices[1]}?`, choices }; }),
  takes: unique(takeStatements),
  quickfire: unique(quickfireSocial.map(card => ({ ...card, text:`Name three ${card.text}.` }))),
  charades: unique(charadesCards), taboo: unique(wordplayCards), mindmeld: unique(mindmeldPrompts), heist: heistCards,
};
export const PARTY_CARD_COUNT=Object.values(PARTY_CATALOGUE).reduce((total,cards)=>total+cards.length,0);
