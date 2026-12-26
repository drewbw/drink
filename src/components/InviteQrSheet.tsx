import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RoleTabs } from './EventChoiceBars';
import { IconButton, SpringPressable, WiggleIcon } from './Motion';
import { MotionSurface } from './MotionSurface';
import { SOFT_LINE } from './RoleAvatar';
import { SheetGrip, SmoothModal as Modal } from './SmoothModal';
import { ROLE_LABELS, type EventRole } from '../lib/events';
import { copyInviteLink, createInviteUrl, type EventInvite } from '../lib/invites';
import { colors, fonts } from '../theme';

/** One tappable line in the panel under the QR. */
export function InviteRow({ divided, icon, label, onPress }: { divided?: boolean; icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return <SpringPressable onPress={onPress} scaleTo={.98} style={[styles.row, divided && styles.divided]}>
    <WiggleIcon color={colors.ink} name={icon} size={20} />
    <Text style={styles.rowLabel}>{label}</Text>
    <Ionicons color={colors.faint} name="chevron-forward" size={16} />
  </SpringPressable>;
}

/** A floating sheet with the QR for one role: while an event is being made, and any time after from the event itself.
 *  The code beneath it only ever lets people in as guests, so it says so. */
export function InviteQrSheet({ children, code, eventTitle, invite, loading = false, missing = 'Invitation unavailable. Close and try again.', note, onClose, onRole, overlay, role, shareLead, title }: {
  /** Extra rows, shown together in one panel once there is a QR. */
  children?: ReactNode;
  code: string | null;
  /** Named in the shared message. */
  eventTitle?: string;
  invite: EventInvite | null;
  /** The invite is still on its way: spin instead of saying it is missing. */
  loading?: boolean;
  /** Shown in place of a QR that can't be had. */
  missing?: string;
  /** One line under the code. */
  note?: string;
  onClose: () => void;
  /** Lets the viewer switch which role the QR hands out. */
  onRole?: (role: EventRole) => void;
  /** Another sheet that opens over this one. */
  overlay?: ReactNode;
  role: EventRole | null;
  /** Opens the shared message, ahead of the link, in place of the usual wording. */
  shareLead?: string;
  /** Names the sheet, in place of the role. */
  title?: string;
}) {
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { setCopied(false); return () => { if (timer.current) clearTimeout(timer.current); }; }, [role]);
  const copy = (value: string) => {
    copyInviteLink(value);
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1800);
  };
  const shownRole = role ?? 'guest';
  const name = ROLE_LABELS[shownRole].singular.toLowerCase();
  const url = invite && role ? createInviteUrl(invite.token, role) : null;
  const bottom = Math.max(insets.bottom, 12);
  const size = Math.round(Math.max(150, Math.min(228, width - 112)));
  return <Modal onRequestClose={onClose} transparent visible={Boolean(role)}>
    <View style={[styles.backdrop, { paddingBottom: bottom }]}>
      <Pressable accessible={false} onPress={onClose} style={StyleSheet.absoluteFill} />
      <MotionSurface style={[styles.sheet, { maxHeight: height - bottom - insets.top - 12 }]}>
        <SheetGrip style={styles.grip} />
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>{title ?? `${ROLE_LABELS[shownRole].singular} invite`}</Text>
          <IconButton accessibilityLabel="Close QR invite" color={colors.ink} name="close" onPress={onClose} size={18} style={styles.close} />
        </View>
        <ScrollView alwaysBounceVertical={false} showsVerticalScrollIndicator={false} style={styles.scroller}>
          {onRole ? <View style={styles.tabs}><RoleTabs onChange={(next) => { if (next !== role) onRole(next); }} value={shownRole} /></View> : null}
          <View style={styles.qr}>
            {url ? <View accessible accessibilityLabel={`QR code. Scanning it joins as ${name}`} accessibilityRole="image"><QRCode backgroundColor="#FFFFFF" color={colors.ink} ecl="M" size={size} value={url} /></View>
              : loading ? <View style={[styles.loading, { height: size }]}><ActivityIndicator color={colors.ink} /></View> : <Text style={styles.missing}>{missing}</Text>}
          </View>
          {code ? <SpringPressable accessibilityLabel={copied ? 'Event code copied' : `Copy event code ${code.split('').join(' ')}. Guests can join with it`} onPress={() => copy(code)} scaleTo={.98} style={styles.code}>
            <Text style={styles.codeLabel}>Guest code</Text>
            <Text style={styles.codeValue}>{code}</Text>
            <WiggleIcon color={copied ? colors.ink : colors.muted} name={copied ? 'checkmark' : 'copy-outline'} size={16} />
          </SpringPressable> : null}
          {note ? <Text style={styles.note}>{note}</Text> : null}
          {url && children ? <View style={styles.panel}>{children}</View> : null}
        </ScrollView>
        {url ? <SpringPressable onPress={() => { void Share.share({ message: shareLead ? `${shareLead} ${url}` : `Join ${eventTitle ?? 'my event'} as ${name}: ${url}` }).catch(() => undefined); }} style={styles.share}><WiggleIcon color={colors.inverse} name="link-outline" size={18} /><Text style={styles.shareText}>Share invite</Text></SpringPressable> : null}
      </MotionSurface>
      {overlay}
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', paddingHorizontal: 12, backgroundColor: '#11110F40' },
  sheet: { width: '100%', maxWidth: 480, alignSelf: 'center', borderRadius: 34, backgroundColor: colors.canvas, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 12, overflow: 'hidden' },
  grip: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#E9E9E7', alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 12, marginBottom: 10, paddingLeft: 12, paddingRight: 8 },
  title: { flexShrink: 1, color: colors.ink, fontFamily: fonts.regular, fontSize: 29, lineHeight: 41, letterSpacing: -1.2 },
  close: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: SOFT_LINE, alignItems: 'center', justifyContent: 'center' },
  scroller: { flexGrow: 0, flexShrink: 1 },
  tabs: { marginBottom: 10 },
  panel: { borderRadius: 24, borderWidth: 1, borderColor: SOFT_LINE, paddingHorizontal: 16, marginBottom: 12 },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 14 },
  divided: { borderTopWidth: 1, borderTopColor: SOFT_LINE },
  rowLabel: { flex: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 14, letterSpacing: -.2 },
  qr: { paddingTop: 22, paddingBottom: 18, paddingHorizontal: 20, alignItems: 'center' },
  loading: { justifyContent: 'center' },
  note: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18, textAlign: 'center', paddingHorizontal: 28, marginTop: -4, marginBottom: 18 },
  missing: { color: colors.muted, fontFamily: fonts.regular, fontSize: 13, lineHeight: 20, textAlign: 'center', paddingVertical: 56 },
  code: { minHeight: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  codeLabel: { color: colors.muted, fontFamily: fonts.medium, fontSize: 14 },
  codeValue: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 16, letterSpacing: 2 },
  share: { flexDirection: 'row', gap: 8, minHeight: 56, borderRadius: 24, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  shareText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
});
