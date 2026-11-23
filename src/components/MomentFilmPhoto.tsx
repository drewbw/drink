import { memo, useCallback, useId, useRef, useState } from 'react';
import { Image as Texture, Platform, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Defs, FeColorMatrix, Filter, Image as SvgImage, RadialGradient, Rect, Stop } from 'react-native-svg';
const FILM_GRAIN = require('../../assets/moments/film-grain.png');

/** Colour transform fitted to the supplied POV references and matched shared car surfaces; subtle lens falloff and grain. */
export const MomentFilmPhoto = memo(function MomentFilmPhoto({ uri, film, fit = 'cover', onAspect, onReady, onError }: { uri: string; film: boolean; fit?: 'cover' | 'contain'; onAspect?: (ratio: number) => void; onReady: () => void; onError: () => void }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  // Browser SVG defaults to linear light; Android's ColorMatrix processes sRGB.
  const colorSpace = Platform.OS === 'web' ? { colorInterpolationFilters: 'sRGB' } : {};
  const renderKey = `${film}:${uri}`;
  const loaded = useRef({ key: renderKey, photo: false, grain: false, notified: false });
  if (loaded.current.key !== renderKey) loaded.current = { key: renderKey, photo: false, grain: false, notified: false };
  const photoLoaded = useCallback(() => {
    if (loaded.current.key !== renderKey) return;
    loaded.current.photo = true;
    if (loaded.current.grain && !loaded.current.notified) { loaded.current.notified = true; onReady(); }
  }, [renderKey, onReady]);
  const grainLoaded = useCallback(() => {
    if (loaded.current.key !== renderKey) return;
    loaded.current.grain = true;
    if (loaded.current.photo && !loaded.current.notified) { loaded.current.notified = true; onReady(); }
  }, [renderKey, onReady]);
  // Film keeps the same framing as the unfiltered photo: in 'contain' the filtered layer is sized to the photo
  // itself (centred), so it is never zoomed and the grain never lands on the bars around it.
  const [aspect, setAspect] = useState<number | null>(null);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  if (!film) return <Image source={{ uri }} contentFit={fit} style={StyleSheet.absoluteFill} transition={0} onLoad={(event) => { const { width, height } = event.source ?? {}; if (onAspect && width && height) onAspect(width / height); onReady(); }} onError={onError} />;
  const fitted = fit === 'contain' && aspect && box ? (box.width / box.height > aspect ? { width: box.height * aspect, height: box.height } : { width: box.width, height: box.width / aspect }) : null;
  const sourceLoaded = (event?: { nativeEvent?: { source?: { width?: number; height?: number } } }) => {
    const { width, height } = event?.nativeEvent?.source ?? {};
    if (width && height) { setAspect(width / height); onAspect?.(width / height); }
    photoLoaded();
  };
  return <View style={[StyleSheet.absoluteFill, s.centre]} collapsable={false} onLayout={(event) => { const { width, height } = event.nativeEvent.layout; setBox((old) => old && old.width === width && old.height === height ? old : { width, height }); }}>
    {/* Native Image emits onLoad even when Fresco already cached the SVG bitmap. */}
    <Texture source={{ uri }} resizeMode="cover" style={[StyleSheet.absoluteFill, { opacity: 0 }]} onLoad={sourceLoaded} onError={onError} />
    {fit === 'contain' && !fitted ? null : <View style={fitted ?? StyleSheet.absoluteFill} collapsable={false}>
    <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
      <Defs>
        <Filter {...colorSpace} id={`film${id}`} x="0%" y="0%" width="100%" height="100%">
          <FeColorMatrix type="matrix" values="0.9233664 -0.3000235 0.5105804 0 -0.1379085 -0.0781899 0.7162926 0.4145100 0 -0.0686958 0.0174918 -0.1088566 1.1726042 0 -0.0825069 0 0 0 1 0" />
          <FeColorMatrix type="matrix" values="0.985 0 0 0 0.015 0 0.967 0 0 0.033 0 0 0.964 0 0.036 0 0 0 1 0" />
        </Filter>
        <RadialGradient id={`lens${id}`} cx="50%" cy="45%" rx="76%" ry="76%"><Stop offset="74%" stopColor="#17141E" stopOpacity="0" /><Stop offset="1" stopColor="#17141E" stopOpacity="0.02" /></RadialGradient>
      </Defs>
      <SvgImage href={{ uri }} width="100%" height="100%" preserveAspectRatio="xMidYMid slice" filter={`url(#film${id})`} onLoad={photoLoaded} />
      <Rect width="100%" height="100%" fill={`url(#lens${id})`} />
    </Svg>
    <Texture pointerEvents="none" source={FILM_GRAIN} resizeMode="repeat" onLoad={grainLoaded} onError={onError} style={[StyleSheet.absoluteFill, { opacity: .12 }]} />
    </View>}
  </View>;
});

const s = StyleSheet.create({ centre: { alignItems: 'center', justifyContent: 'center' } });
