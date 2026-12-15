import { PARTY_CATALOGUE } from './partyCatalogue';
import { HEIST_PICKS, tallyHeist } from './partyHeist';
import { GAME_INFO, isAvailableGame, isBinaryGame, isPerformanceGame, normalisePartyAnswer, type GameKind } from './partyLibrary';
export { GAME_INFO, type GameKind } from './partyLibrary';
export type GamePack = 'light';
export type GamePhase = 'lobby' | 'roles' | 'clues' | 'vote' | 'reveal' | 'finished' | 'perform-ready' | 'perform';
export type PartyPlayer = { id: string; name: string; avatar?: string | null; score: number };
export type PartyResult = { counts: Record<string, number>; winners: string[]; imposter?: string; word?: string; caught?: boolean; yes?: number; no?: number; skipped: number; matches?: { answer: string; players: string[] }[]; points?: number; performer?: string; passed?: number; cops?: string[]; picks?: Record<string, string>; guarded?: string[]; gains?: Record<string, number> };
export type PartyRoom = {
  id: string; kind: GameKind; pack: GamePack; host: string; phase: GamePhase;
  round: number; rounds: number; players: PartyPlayer[]; prompt: string; category: string;
  submitted: string[]; mine?: string; role?: 'imposter' | 'crew'; word?: string;
  result?: PartyResult; deadline?: string; version: number; can_takeover?: boolean;
  choices?: string[]; forbidden?: string[]; performer?: string; cursor?: number; turn_points?: number; passed?: number;
};
export type LocalParty = PartyRoom & { deck: number[]; cursor: number; ballots: Record<string,string>; secret: { imposter: string; word: string }; ready: string[] };
export function contentFor(kind: GameKind, _pack: GamePack = 'light') { return PARTY_CATALOGUE[kind]; }
export function shuffled<T>(values: readonly T[], random = Math.random): T[] {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [result[i], result[j]] = [result[j], result[i]]; }
  return result;
}
// Interleave independently shuffled topics so a run never gets stuck on food or work.
export function balancedDeck(kind: GameKind, random = Math.random): number[] {
  const groups = new Map<string,number[]>();
  contentFor(kind).forEach((card,index) => groups.set(card.category,[...(groups.get(card.category) ?? []),index]));
  const buckets=shuffled([...groups.values()].map(group=>shuffled(group,random)),random);
  const result:number[]=[];
  for(let depth=0;buckets.some(group=>group.length>depth);depth++)for(const group of shuffled(buckets,random))if(group[depth]!==undefined)result.push(group[depth]);
  return result;
}
export function cleanPlayerNames(names: string[], minimum = 3) {
  const clean = names.map(name => name.trim().replace(/\s+/g, ' '));
  if (clean.length < minimum || clean.length > 16) throw Error(`Choose between ${minimum} and 16 players.`);
  if (clean.some(name => !name || Array.from(name).length > 24)) throw Error('Give everyone a name of up to 24 characters.');
  if (new Set(clean.map(name => name.toLocaleLowerCase())).size !== clean.length) throw Error('Use a different name for each player.');
  return clean;
}
export function createLocalParty(kind: GameKind, pack: GamePack, names: string[], rounds: number, random = Math.random): LocalParty {
  if (!GAME_INFO[kind]) throw Error('Choose a supported game.');
  if (!isAvailableGame(kind)) throw Error('Choose one of the current games.');
  if (pack !== 'light') throw Error('Choose a supported question pack.');
  if (!(isPerformanceGame(kind) ? [1,2,3] : [5,10,15]).includes(rounds)) throw Error(isPerformanceGame(kind) ? 'Choose 1, 2 or 3 turns each.' : 'Choose 5, 10 or 15 rounds.');
  const players = cleanPlayerNames(names,GAME_INFO[kind].min).map((name, i) => ({ id: `local-${i}`, name, score: 0 }));
  const room: LocalParty = { id: `local-${Date.now()}`, kind, pack, host: players[0].id, phase: 'lobby', round: 0, rounds: isPerformanceGame(kind) ? rounds*players.length : rounds, players, prompt: '', category: '', submitted: [], version: 0, deck: balancedDeck(kind, random), cursor: -1, ballots: {}, secret: { imposter: '', word: '' }, ready: [] };
  return nextLocalRound(room, random);
}
function deal(room: LocalParty): LocalParty {
  const cursor=room.cursor+1;
  const card=contentFor(room.kind)[room.deck[cursor%room.deck.length]];
  if(!card)throw Error('This game’s cards could not be loaded. Start a new game.');
  return {...room,cursor,prompt:room.kind==='imposter'?'':card.text,category:card.category,choices:card.choices,forbidden:card.forbidden,secret:{...room.secret,word:card.text},version:room.version+1};
}
export function nextLocalRound(room: LocalParty, random = Math.random): LocalParty {
  if (!['lobby', 'reveal'].includes(room.phase)) throw Error('Finish this round first.');
  if (room.round >= room.rounds) return { ...room, phase: 'finished', version: room.version + 1 };
  const round=room.round+1;
  return deal({...room,round,phase:isPerformanceGame(room.kind)?'perform-ready':room.kind==='imposter'?'roles':'vote',performer:isPerformanceGame(room.kind)?room.players[(round-1)%room.players.length].id:undefined,secret:{imposter:room.players[Math.floor(random()*room.players.length)].id,word:''},ballots:{},submitted:[],ready:[],result:undefined,deadline:undefined,turn_points:0,passed:0});
}
export function localRole(room: LocalParty, player: string) {
  if (!room.players.some(p => p.id === player)) throw Error('Player not found.');
  return player === room.secret.imposter ? { role: 'imposter' as const } : { role: 'crew' as const, word: room.secret.word };
}
export function readyLocalPlayer(room: LocalParty, player: string): LocalParty {
  if (room.phase !== 'roles' || !room.players.some(p => p.id === player)) throw Error('This role is no longer available.');
  const ready = [...new Set([...room.ready, player])];
  return { ...room, ready, phase: ready.length === room.players.length ? 'clues' : 'roles', deadline: ready.length === room.players.length ? new Date(Date.now() + 120_000).toISOString() : undefined, version: room.version + 1 };
}
export function openLocalVote(room: LocalParty): LocalParty {
  if (room.phase !== 'clues') throw Error('Give your clues first.');
  return { ...room, phase: 'vote', submitted: [], ballots: {}, version: room.version + 1 };
}
export function tallyParty(kind: GameKind, players: PartyPlayer[], ballots: Record<string, string>, secret?: { imposter: string; word: string }): PartyResult {
  const counts:Record<string,number>=Object.create(null);
  const groups=new Map<string,{answer:string;players:string[]}>();
  let skipped = 0, yes = 0, no = 0;
  for (const player of players) {
    const vote = ballots[player.id];
    if (!vote || vote === 'skip') skipped++;
    else if (kind === 'never') { if (vote === 'yes') yes++; else no++; }
    else if(kind==='mindmeld'){const key=normalisePartyAnswer(vote);const group=groups.get(key)??{answer:vote,players:[]};group.players.push(player.id);groups.set(key,group);}
    else counts[vote] = (counts[vote] ?? 0) + 1;
  }
  const max = Math.max(0, ...Object.values(counts));
  const winners = players.filter(p => max > 0 && counts[p.id] === max).map(p => p.id);
  if (kind === 'never') return { counts: {}, winners: [], yes, no, skipped };
  if(kind==='mindmeld')return{counts:{},winners:[],matches:[...groups.values()].sort((a,b)=>b.players.length-a.players.length),skipped};
  return { counts, winners, skipped, ...(kind === 'imposter' && secret ? { imposter: secret.imposter, word: secret.word, caught: (counts[secret.imposter] ?? 0) > players.length / 2 } : {}) };
}
export function submitLocalVote(room: LocalParty, player: string, vote: string): LocalParty {
  if (room.phase !== 'vote' || !room.players.some(p => p.id === player) || room.submitted.includes(player)) throw Error('This answer is already sealed.');
  vote=vote.trim().replace(/\s+/g,' ');
  const valid=room.kind==='heist'?vote==='skip'||HEIST_PICKS.includes(vote):room.kind==='mindmeld'?vote.length>0&&Array.from(vote).length<=40&&!/[\u0000-\u001f]/.test(vote):room.kind==='never'?['yes','no','skip'].includes(vote):isBinaryGame(room.kind)?['a','b','skip'].includes(vote):vote==='skip'||room.players.some(p=>p.id===vote&&(room.kind!=='imposter'||p.id!==player));
  if(!valid)throw Error('Choose a valid answer.');
  const ballots = { ...room.ballots, [player]: vote };
  const submitted = [...room.submitted, player];
  if (submitted.length < room.players.length) return { ...room, ballots, submitted, version: room.version + 1 };
  const result: PartyResult = room.kind==='heist' ? tallyHeist(room.players, ballots, room.round) : tallyParty(room.kind, room.players, ballots, room.secret);
  const players=room.players.map(p=>({...p,score:p.score+(room.kind==='heist'?(result.gains?.[p.id]??0):room.kind==='likely'?Number(result.winners.includes(ballots[p.id])):room.kind==='imposter'?(p.id===room.secret.imposter?(result.caught?0:2):(result.caught?1:0)):room.kind==='mindmeld'?Math.max(0,(result.matches?.find(group=>group.players.includes(p.id))?.players.length??1)-1):0)}));
  return { ...room, players, ballots:{}, submitted, result, phase: 'reveal', version: room.version + 1 };
}
function finishPerformance(room:LocalParty):LocalParty{
  const points=room.turn_points??0;
  return{...room,phase:'reveal',deadline:undefined,players:room.players.map(p=>p.id===room.performer?{...p,score:p.score+points}:p),result:{counts:{},winners:[],skipped:0,points,performer:room.performer,passed:room.passed??0},version:room.version+1};
}
export function performLocalAction(room:LocalParty,operation:string,cursor:number,now=Date.now()):LocalParty{
  if(!isPerformanceGame(room.kind)||cursor!==room.cursor)throw Error('That card has changed.');
  if(operation==='perform-start'){
    if(room.phase!=='perform-ready')throw Error('This turn has already started.');
    return{...room,phase:'perform',deadline:new Date(now+(room.kind==='quickfire'?8000:60000)).toISOString(),version:room.version+1};
  }
  if(room.phase!=='perform')throw Error('Start the turn first.');
  const expired=now>=Date.parse(room.deadline!);
  if(operation==='perform-end')return finishPerformance(room);
  if(!['perform-hit','perform-skip'].includes(operation))throw Error('Choose a valid action.');
  if(room.kind!=='quickfire'&&expired)return finishPerformance(room);
  if(room.kind==='quickfire'&&now<Date.parse(room.deadline!)-5000)throw Error('Read the category first.');
  const next={...room,turn_points:(room.turn_points??0)+Number(operation==='perform-hit'),passed:(room.passed??0)+Number(operation==='perform-skip')};
  return room.kind==='quickfire'?finishPerformance(next):deal(next);
}
