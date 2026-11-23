import { useEffect, useRef, useState } from 'react';
import { Animated, AppState, Easing, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { SpringPressable } from './Motion';
import { ProfileAvatar } from './ProfileAvatar';
import { partyGameStyles as s } from './partyGameStyles';
import { GAME_INFO, type PartyRoom } from '../lib/partyEngine';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';

type Props={room:PartyRoom;local:boolean;me:string;busy:boolean;clockOffset:number;onAction:(operation:string,value?:string)=>void};
export function PartyPerformanceRound({room,local,me,busy,clockOffset,onAction}:Props){
  const [visible,setVisible]=useState(false),[now,setNow]=useState(Date.now());
  const [stageHeight,setStageHeight]=useState(0);
  const compact=stageHeight>0&&stageHeight<640;
  const sent=useRef(''),expiredSent=useRef(false),beeped=useRef(false);
  const clockProgress=useRef(new Animated.Value(1)).current;
  const reduced=useReducedMotion();
  const actor=room.players.find(p=>p.id===room.performer);
  const mine=local||me===room.performer;
  const quick=room.kind==='quickfire',running=room.phase==='perform';
  const remaining=room.deadline?Math.min(running?(quick?8000:60000):Infinity,Math.max(0,Date.parse(room.deadline)-now-clockOffset)):0;
  const reading=quick&&running&&remaining>5000;
  const seconds=reading?Math.ceil((remaining-5000)/1000):Math.ceil(remaining/1000);
  const color=GAME_INFO[room.kind].color;
  const participant=local||room.players.some(p=>p.id===me);
  const canRecover=participant&&room.deadline&&now+clockOffset>=Date.parse(room.deadline)+(quick&&running?30000:0);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),250);return()=>clearInterval(timer);},[]);
  useEffect(()=>{
    const left=room.deadline?Math.max(0,Date.parse(room.deadline)-Date.now()-clockOffset):0;
    clockProgress.setValue(Math.min(1,left/(quick?8000:60000)));
    if(!running||reduced)return;
    const animation=Animated.timing(clockProgress,{toValue:0,duration:left,easing:Easing.linear,useNativeDriver:true,isInteraction:false});
    animation.start();return()=>animation.stop();
  },[room.deadline,running,quick,clockOffset,reduced,clockProgress]);
  useEffect(()=>{if(reduced)clockProgress.setValue(Math.min(1,remaining/(quick?8000:60000)));},[remaining,reduced,quick,clockProgress]);
  useEffect(()=>{const sub=AppState.addEventListener('change',()=>setVisible(false));return()=>sub.remove();},[]);
  useEffect(()=>{sent.current='';},[room.cursor,room.phase,busy]);
  useEffect(()=>{
    if(!running||remaining>0)return;
    if(!beeped.current){beeped.current=true;void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(()=>undefined);}
    if(!quick&&!busy&&!expiredSent.current&&(mine||me===room.host)){expiredSent.current=true;onAction('perform-end',String(room.cursor));}
  },[remaining,running,quick,busy,mine,me,room.host,room.cursor,onAction]);
  const action=(operation:string)=>{
    const key=`${room.phase}:${room.cursor}`;
    if(busy||sent.current===key)return;sent.current=key;
    void Haptics.selectionAsync().catch(()=>undefined);onAction(operation,String(room.cursor));
  };
  const button=(label:string,operation:string,secondary=false,disabled=false)=><SpringPressable accessibilityRole="button" disabled={busy||disabled} accessibilityState={{disabled:busy||disabled}} onPress={()=>action(operation)} style={[s.button,secondary&&s.secondary,(busy||disabled)&&{opacity:.4}]}><Text style={[s.buttonText,secondary&&{color:colors.ink}]}>{label}</Text></SpringPressable>;
  const heading=<View style={[s.roundHeader,compact&&{marginBottom:0,gap:6}]}><View style={s.rowBetween}><Text style={s.label}>Turn {room.round} of {room.rounds} · {actor?.name}</Text>{compact&&running?<Text style={s.pill}>{room.turn_points??0} {(room.turn_points??0)===1?'POINT':'POINTS'}</Text>:null}</View><View style={s.progress}><View style={[s.progressFill,{width:`${(room.round-1)/room.rounds*100}%`,backgroundColor:color}]}/></View></View>;
  if(mine&&!visible)return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.roundScroll,s.passScroll]}>{heading}<ProfileAvatar name={actor?.name??'Player'} uri={actor?.avatar} size={64}/><Text style={s.label}>{local?'Pass the phone to':'Your turn'}</Text><Text style={s.passName}>{actor?.name}</Text><Text style={s.body}>{quick?'Three answers. Five seconds. Read the category when the turn begins.':`Keep the screen to yourself. ${room.kind==='taboo'?'Describe the word without the five forbidden clues.':'Act out the card without speaking or spelling.'}`}</Text><SpringPressable accessibilityRole="button" onPress={()=>setVisible(true)} style={s.button}><Text style={s.buttonText}>{running?'Resume my turn':quick?'I’m ready':'Show my card'}</Text></SpringPressable><Text style={s.footnote}>{running?'The timer keeps running while the screen is covered.':'Everyone gets the same number of turns.'}</Text></ScrollView>;
  return <View style={{flex:1}} onLayout={event=>setStageHeight(event.nativeEvent.layout.height)}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.roundScroll,compact&&{paddingHorizontal:20,paddingTop:10,gap:12}]}>{heading}
    {!compact?<View style={p.actor}><ProfileAvatar name={actor?.name??'Player'} uri={actor?.avatar} size={34}/><Text style={s.playerName}>{actor?.name}{mine?' · your turn':' is up'}</Text><Text style={s.pill}>{room.turn_points??0} {(room.turn_points??0)===1?'POINT':'POINTS'}</Text></View>:null}
    {running?<View style={[p.clock,{backgroundColor:color},compact&&{padding:14,flexDirection:'row',gap:14,borderRadius:16}]}><Text style={[p.clockNumber,compact&&{fontSize:34,lineHeight:47,letterSpacing:-1}]}>{reading?seconds:quick?seconds:`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`}</Text><View style={{width:compact?undefined:'100%',flex:compact?1:undefined,alignItems:compact?'stretch':'center'}}><Text accessibilityLiveRegion="polite" style={p.clockLabel}>{reading?'Read it. Your five seconds start next.':remaining?'Go, go, go.':quick?'Time. Did all three count?':'Time’s up.'}</Text><View style={p.clockTrack}><Animated.View style={[p.clockFill,{width:'100%',transformOrigin:'left center',transform:[{scaleX:clockProgress}]}]}/></View></View></View>:null}
    {mine||quick&&running?<View style={[p.card,compact&&{padding:16,gap:10,minHeight:150}]}><Text style={s.label}>{running?room.category:quick?'Your category is hidden until you start':room.category}</Text>{!quick||running?<Text accessibilityRole="header" style={[p.word,compact&&{fontSize:25,lineHeight:35}]}>{room.prompt}</Text>:<Ionicons name="timer-outline" size={52} color={colors.ink}/>}{room.kind==='taboo'?<View style={[p.forbidden,compact&&{paddingTop:10}]}><Text style={p.forbiddenLabel}>DON’T SAY</Text><View style={compact?{flexDirection:'row',flexWrap:'wrap',gap:7}:{gap:6}}>{room.forbidden?.map(word=><Text key={word} style={[p.forbiddenWord,compact&&{fontSize:13,lineHeight:21,paddingHorizontal:9,paddingVertical:4,backgroundColor:'white',borderRadius:7}]}>{word}</Text>)}</View></View>:null}</View>:<View style={p.card}><Ionicons name={room.kind==='taboo'?'chatbubble-ellipses-outline':'body-outline'} size={42} color={colors.ink}/><Text style={s.stageTitle}>{running?'Get guessing.':'Get ready to guess.'}</Text><Text style={s.body}>{room.kind==='taboo'?'Only the clue-giver sees the word. Listen closely and call out your guesses.':'Only the actor sees the card. Watch closely and call out your guesses.'}</Text></View>}
    </ScrollView><View style={p.footer}>{mine?!running?<>{button(quick?'Reveal & start':'Start my 60 seconds','perform-start')}<Text style={s.footnote}>{quick?'3 seconds to read, then 5 seconds to answer.':'One point per correct guess. Pass any card.'}</Text></>:quick?<>{button('Got all three · +1','perform-hit',false,reading)}{button('Not this time','perform-skip',true,reading)}<Text style={s.footnote}>The group decides. Answers must be different and fit the category.</Text></>:<><View style={p.actions}><View style={{flex:1}}>{button('Pass','perform-skip',true,remaining===0)}</View><View style={{flex:1.35}}>{button('Got it · +1','perform-hit',false,remaining===0)}</View></View><Pressable accessibilityRole="button" style={s.skip} disabled={busy} onPress={()=>action('perform-end')}><Text style={s.hint}>Finish this turn</Text></Pressable></>:<>{canRecover&&(running||me===room.host)?button(quick?'Finish without a point':running?'See turn score':'Skip this absent player','perform-end',true):null}<Text style={s.footnote}>{running?`${actor?.name} marks correct guesses on their phone.`:`${actor?.name} will start the turn.`}</Text></>}
  </View></View>;
}
const p=StyleSheet.create({footer:{paddingHorizontal:28,paddingTop:12,paddingBottom:10,gap:10,maxWidth:560,width:'100%',alignSelf:'center',borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:colors.line,backgroundColor:colors.canvas},actor:{flexDirection:'row',alignItems:'center',gap:10},clock:{borderRadius:22,padding:22,alignItems:'center',gap:6},clockNumber:{fontFamily:fonts.bold,fontSize:61,lineHeight:85,letterSpacing:-2,color:colors.ink,fontVariant:['tabular-nums']},clockLabel:{fontFamily:fonts.medium,fontSize:11,lineHeight:18,color:colors.ink},clockTrack:{height:3,width:'100%',backgroundColor:'#FFFFFF70',marginTop:12,borderRadius:2,overflow:'hidden'},clockFill:{height:'100%',backgroundColor:colors.ink},card:{padding:24,borderRadius:20,backgroundColor:colors.surface,gap:18,minHeight:180,justifyContent:'center'},word:{fontFamily:fonts.semibold,fontSize:28,lineHeight:39,color:colors.ink,letterSpacing:-.5},forbidden:{borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.line,paddingTop:15,gap:6},forbiddenLabel:{fontFamily:fonts.semibold,fontSize:9,letterSpacing:1.4,color:colors.muted,marginBottom:3},forbiddenWord:{fontFamily:fonts.medium,fontSize:17,lineHeight:25,color:colors.ink},actions:{flexDirection:'row',gap:10}});
