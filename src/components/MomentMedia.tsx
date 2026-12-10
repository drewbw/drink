import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { momentVideoAvailable } from '../lib/momentMedia';
import { fonts } from '../theme';

/**
 * `cacheKey` / `thumbnailKey` name the stored file, so a re-signed URL for the same file is still a cache hit.
 * `current` (feed only): a video gets a player once its card has been the one showing, and gives it up when the feed
 * moves on. Cards beside it show their still instead, so nothing is streamed for a video nobody has reached.
 */
type Props = { uri: string; thumbnail?: string; cacheKey?: string; thumbnailKey?: string; current?: boolean; kind: 'photo' | 'video'; active?: boolean; controlsTop?: number; fit?: 'contain' | 'cover'; onAspect?: (ratio: number) => void; onReady?: () => void; onError?: () => void; onPaused?: (paused: boolean) => void };
type LoadEvent = { source?: { width?: number; height?: number } };
const reportAspect = (event: LoadEvent, onAspect?: (ratio: number) => void) => {
  const width = event.source?.width ?? 0; const height = event.source?.height ?? 0;
  if (onAspect && width > 0 && height > 0) onAspect(width / height);
};
const keyed = (uri: string, cacheKey?: string) => cacheKey ? { uri, cacheKey } : { uri };
export function MomentMedia(props: Props) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [props.uri]);
  const [started, setStarted] = useState(props.current === undefined || Boolean(props.active));
  useEffect(() => {
    if (props.current === undefined) return;
    if (props.current && props.active) setStarted(true);
    else if (!props.current) setStarted(false);
  }, [props.current, props.active]);
  if (failed || !props.uri) return <View style={s.fallback}><Ionicons name="cloud-offline-outline" size={28} color="#FFFFFF" /><Text style={s.message}>Couldn’t load this moment.</Text><Pressable accessibilityRole="button" onPress={() => setFailed(false)}><Text style={s.retry}>Try again</Text></Pressable></View>;
  if (props.kind === 'video' && momentVideoAvailable()) {
    if (started) return <NativeVideo {...props} onError={() => { setFailed(true); props.onError?.(); }} />;
    // The same still a playing video shows until its first frame.
    return <View style={StyleSheet.absoluteFill}>
      {props.thumbnail ? <Image source={keyed(props.thumbnail, props.thumbnailKey)} style={StyleSheet.absoluteFill} contentFit={props.fit ?? 'contain'} cachePolicy="memory-disk" pointerEvents="none" onLoad={(event) => reportAspect(event, props.onAspect)} /> : null}
    </View>;
  }
  const still = props.kind === 'video' ? keyed(props.thumbnail ?? props.uri, props.thumbnail ? props.thumbnailKey : undefined) : keyed(props.uri, props.cacheKey);
  return <View style={StyleSheet.absoluteFill}>
    <Image source={still} style={StyleSheet.absoluteFill} contentFit={props.fit ?? 'contain'} transition={0} cachePolicy="memory-disk" recyclingKey={still.cacheKey ?? still.uri} onLoad={(event) => { reportAspect(event, props.onAspect); props.onReady?.(); }} onError={() => { setFailed(true); props.onError?.(); }} accessibilityLabel={props.kind === 'video' ? 'Video preview' : 'Moment photo'} />
    {props.kind === 'video' ? <View style={s.fallback}><Ionicons name="play-circle-outline" size={38} color="#FFFFFF" /><Text style={s.message}>Video needs the new Android build.</Text></View> : null}
  </View>;
}
function NativeVideo({ uri, thumbnail, thumbnailKey, active, controlsTop = 76, fit = 'contain', onAspect, onReady, onError, onPaused }: Props) {
  const { useVideoPlayer, VideoView } = require('expo-video') as typeof import('expo-video');
  const [muted, setMuted] = useState(true);
  const [paused, setPaused] = useState(false);
  const [loading, setLoading] = useState(true);
  const [firstFrame, setFirstFrame] = useState(false);
  // Cached: a looping clip is downloaded once, not once per loop. Local files (a draft) need no cache.
  const source = useMemo(() => /^https?:/.test(uri) ? { uri, useCaching: true } : uri, [uri]);
  const player = useVideoPlayer(source, (instance) => { instance.loop = true; instance.muted = true; });
  useEffect(() => {
    setLoading(true); setFirstFrame(false);
    const loaded = () => { setLoading(false); };
    const subscription = player.addListener('statusChange', ({ status, error }) => {
      if (status === 'readyToPlay') loaded();
      if (status === 'error' || error) onError?.();
    });
    if (player.status === 'readyToPlay') loaded();
    // Without a thumbnail, the video track reports the frame size instead.
    const track = player.addListener('videoTrackChange', ({ videoTrack }) => {
      const size = videoTrack?.size;
      if (!thumbnail && size && size.width > 0 && size.height > 0) onAspect?.(size.width / size.height);
    });
    return () => { subscription.remove(); track.remove(); };
  }, [player, uri]);
  useEffect(() => { player.muted = muted; }, [muted, player]);
  useEffect(() => { onPaused?.(paused); }, [paused]);
  useEffect(() => { if (active && !paused) player.play(); else player.pause(); }, [active, paused, player]);
  return <View style={StyleSheet.absoluteFill}>
    <Pressable accessibilityRole="button" accessibilityLabel={paused ? 'Play video' : 'Pause video'} style={StyleSheet.absoluteFill} onPress={() => setPaused((value) => !value)}>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit={fit} nativeControls={false} allowsPictureInPicture={false} surfaceType="textureView" onFirstFrameRender={() => { setFirstFrame(true); onReady?.(); }} />
      {thumbnail ? <Image source={keyed(thumbnail, thumbnailKey)} style={[StyleSheet.absoluteFill, firstFrame && s.hidden]} contentFit={fit} cachePolicy="memory-disk" pointerEvents="none" onLoad={(event) => reportAspect(event, onAspect)} /> : null}
      {loading ? <ActivityIndicator color="#FFFFFF" style={s.loading} /> : paused ? <Ionicons name="play" size={38} color="#FFFFFF" style={s.loading} /> : null}
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={muted ? 'Unmute video' : 'Mute video'} onPress={() => setMuted((value) => !value)} style={[s.sound, { top: controlsTop }]}><Ionicons name={muted ? 'volume-mute-outline' : 'volume-high-outline'} size={22} color="#FFFFFF" style={s.soundIcon} /></Pressable>
  </View>;
}
const s = StyleSheet.create({
  fallback: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: '#11110F' },
  message: { color: '#BEBEBE', fontFamily: fonts.medium, fontSize: 12 }, retry: { color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 13, padding: 14 },
  loading: { position: 'absolute', top: '48%', alignSelf: 'center' }, sound: { position: 'absolute', left: 12, top: 76, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  hidden: { opacity: 0 },
  soundIcon: { textShadowColor: '#000000AA', textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 } },
});
