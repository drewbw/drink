import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';
import { SpringPressable } from './Motion';
import { GAME_INFO, GAME_KINDS, type GameKind } from '../lib/partyLibrary';
import { colors, fonts } from '../theme';

export const GAME_ART = {
  likely: require('../../assets/games/likely.png'), imposter: require('../../assets/games/imposter.png'),
  never: require('../../assets/games/never.png'), rather: require('../../assets/games/rather.png'),
  takes: require('../../assets/games/takes.png'), quickfire: require('../../assets/games/quickfire.png'),
  charades: require('../../assets/games/charades.png'), taboo: require('../../assets/games/taboo.png'), mindmeld: require('../../assets/games/mindmeld.png'), heist: require('../../assets/games/heist.png'),
};
export function GameCover({kind,compact=false}:{kind:GameKind;compact?:boolean}){
  return <Image accessible={false} source={GAME_ART[kind]} contentFit="cover" style={compact?styles.setupCover:styles.cover}/>;
}
export function PartyGameLibrary({onPick}:{onPick:(kind:GameKind)=>void}){
  return <View style={styles.grid}>{GAME_KINDS.map(kind=><SpringPressable key={kind} accessibilityRole="button" accessibilityLabel={`Play ${GAME_INFO[kind].title}. ${GAME_INFO[kind].min} to 16 players. ${GAME_INFO[kind].description}`} onPress={()=>onPick(kind)} containerStyle={{width:'47.7%'}}>
    <View style={styles.art}><GameCover kind={kind}/></View>
    <Text style={styles.title}>{GAME_INFO[kind].title}</Text>
  </SpringPressable>)}</View>;
}
const styles=StyleSheet.create({
  grid:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',rowGap:24},
  art:{borderRadius:19,overflow:'hidden',marginBottom:10,backgroundColor:colors.surface},
  cover:{width:'100%',aspectRatio:1.05},
  title:{fontFamily:fonts.semibold,fontSize:14,lineHeight:21,color:colors.ink},
  setupCover:{width:'100%',height:172,borderRadius:20,marginBottom:22},
});
