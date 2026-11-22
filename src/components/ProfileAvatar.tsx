import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { colors, fonts } from '../theme';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { getAvatarTemplate } from '../lib/avatarTemplates';
export function ProfileAvatar({ name, uri, size = 40, inverse = false, round = false }: { name?: string | null; uri?: string | null; size?: number; inverse?: boolean; round?: boolean }) {
  const radius = round ? size / 2 : size * .35;
  const [failed, setFailed] = useState<string | null>(null);
  const initial = Array.from(name?.trim() || '?')[0].toLocaleUpperCase();
  const template = getAvatarTemplate(uri);
  return <View accessibilityLabel={name?.trim() || 'Profile'} style={{ width: size, height: size, borderRadius: radius, overflow: 'hidden', backgroundColor: inverse ? colors.ink : colors.surface, alignItems: 'center', justifyContent: 'center' }}>
    {template ? <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel={`${template.name} avatar`}>
      <Rect width="100" height="100" fill={template.color} />
      <Path d={template.face === 'bright' ? 'M12 100Q18 70 50 72Q82 70 88 100' : 'M10 100Q15 72 50 73Q85 72 90 100'} fill={template.ink} opacity=".22" />
      <Circle cx="50" cy="46" r="29" fill={template.ink} opacity=".12" />
      {template.face === 'cool' ? <><Rect x="26" y="36" width="21" height="13" rx="5" fill={template.ink} /><Rect x="53" y="36" width="21" height="13" rx="5" fill={template.ink} /><Path d="M46 40h8" stroke={template.ink} strokeWidth="3" /></> : <><Circle cx="38" cy="42" r="3" fill={template.ink} />{template.face === 'wink' ? <Path d="M57 43q5-6 10 0" fill="none" stroke={template.ink} strokeWidth="3" strokeLinecap="round" /> : <Circle cx="62" cy="42" r="3" fill={template.ink} />}</>}
      <Path d={template.face === 'sunny' ? 'M38 56Q50 73 62 56Z' : 'M39 57Q50 67 61 57'} fill={template.face === 'sunny' ? template.ink : 'none'} stroke={template.ink} strokeWidth="3" strokeLinecap="round" />
      {template.face === 'bright' ? <Path d="M74 17l2 6 6 2-6 2-2 6-2-6-6-2 6-2Z" fill={template.ink} /> : null}
    </Svg> : uri && failed !== uri ? <Image source={{ uri }} contentFit="cover" transition={0} recyclingKey={uri} style={[StyleSheet.absoluteFill, { borderRadius: radius }]} onError={() => setFailed(uri)} /> : <Text allowFontScaling={false} style={{ fontFamily: fonts.semibold, fontSize: Math.round(size * .33), color: inverse ? colors.inverse : colors.ink }}>{initial}</Text>}
  </View>;
}
