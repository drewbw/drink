import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Boop } from './Motion';
import { copyInviteLink } from '../lib/invites';
import { colors, fonts } from '../theme';

export function EventCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return <View style={styles.frame}><Text style={styles.label}>EVENT CODE · GUEST ACCESS</Text><View style={styles.row}><Text selectable style={styles.code}>{code}</Text><Pressable accessibilityRole="button" accessibilityLabel={copied ? 'Event code copied' : 'Copy event code'} hitSlop={6} onPress={() => { copyInviteLink(code); setCopied(true); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => setCopied(false), 1800); }} style={styles.copy}><Boop trigger={copied}><Ionicons name={copied ? 'checkmark' : 'copy-outline'} color={colors.ink} size={18} /></Boop></Pressable></View></View>;
}
const styles = StyleSheet.create({ frame: { alignItems: 'center', paddingTop: 12, paddingBottom: 4 }, label: { color: colors.muted, fontFamily: fonts.medium, fontSize: 8, letterSpacing: 1.3 }, row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 42 }, code: { fontFamily: fonts.semibold, color: colors.ink, fontSize: 25, letterSpacing: 4 }, copy: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' } });
