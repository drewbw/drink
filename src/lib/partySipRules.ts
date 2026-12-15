import type { PartyRoom } from './partyEngine';

/** Social prompts only: never records or verifies anybody's drinking. */
export function sipInstruction(room:PartyRoom):string|null{
  const result=room.result;
  if(room.phase!=='reveal'||!result)return null;
  const name=(id:string|undefined)=>room.players.find(p=>p.id===id)?.name??'The player';
  if(room.kind==='likely')return result.winners.length?`${result.winners.map(name).join(' & ')}: one sip.`:'No votes, no sips.';
  if(room.kind==='never')return result.yes?'Answered “I have”? One sip. No need to say who.':'Nobody answered “I have”. No sips this round.';
  if(room.kind==='imposter')return result.caught?`${name(result.imposter)} was caught. One sip.`:'The bluff worked. Crew, one sip each.';
  if(room.kind==='rather'){
    const a=result.counts.a??0,b=result.counts.b??0;
    if(!a||!b)return 'No split, no sips. Defend that unanimous choice.';
    return a===b?'An even split. One sip together.':`The ${a<b?'first':'second'} option was the smaller side. One sip if that was your pick.`;
  }
  if(room.kind==='quickfire')return result.points?`${name(result.performer)}, choose someone for one sip.`:`${name(result.performer)}, one sip. The next player’s up.`;
  if(room.kind==='taboo')return (result.points??0)>=3?`${name(result.performer)}, three or more! Choose someone for one sip.`:`${name(result.performer)}, one sip. Three correct guesses beats it next turn.`;
  if(room.kind==='heist'){
    const cops=result.cops??[],picks=result.picks??{},gains=result.gains??{};
    const busted=room.players.filter(p=>!cops.includes(p.id)&&picks[p.id]&&(result.guarded??[]).includes(picks[p.id])).map(p=>p.name);
    const idle=room.players.filter(p=>cops.includes(p.id)&&!gains[p.id]).map(p=>p.name);
    if(!busted.length&&!idle.length)return 'Nobody busted, nobody empty-handed. No sips.';
    return [busted.length?`Busted: ${busted.join(' & ')}, one sip.`:'',idle.length?`${idle.join(' & ')} caught nobody: one sip.`:''].filter(Boolean).join(' ');
  }
  return null;
}
