import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, StyleSheet, View } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import Svg, { Path } from 'react-native-svg';

import { closeLaunch, launchSettled, subscribeLaunch } from '../lib/launchSettle';
import { colors } from '../theme';

// The brand lockup: the app icon (traced from assets/android-icon-foreground.png) left of the "drink2" wordmark
// (Manrope ExtraBold, the Home header's -1/21em tracking), as outlines. It paints on the first frame without waiting
// on an image or the brand font, and is the same geometry as assets/splash-icon.png and the Android
// splashscreen_logo drawables (one generator makes all three): keep them in step if either mark changes.
const ICON_PATH = 'M1349.5 0L1380.1 1.7L1406.9 5.2L1433.6 11.9L1460.4 21.3L1491 35.9L1533.1 64.5L1556.1 84.9L1574.6 105.5L1594.7 132.3L1605.8 151.6L1618.8 178.2L1629.9 208.8L1640.2 262.4L1639.9 319.8L1634.5 350.4L1625.2 384.8L1614.2 411.6L1595.7 446L1573.2 476.6L1556 495.7L1533.1 516.3L1506.3 536L1487.2 547L1445.1 566.1L1406.5 576.1L1376.3 580.3L1334.2 580.5L1299.7 576.4L1269.1 568.2L1263.8 564.6L1264.5 560.8L1307.4 510.6L1322.7 496.2L1364.8 495.4L1391.6 492.1L1414.5 486.1L1437.5 477.4L1464.2 462.2L1485.2 446L1504.7 426.9L1531.2 388.6L1545 358L1553.8 323.6L1556.3 293L1554.2 258.6L1546.7 227.9L1534 197.3L1514.3 166.7L1494.9 144L1471.9 124.7L1448.1 109.3L1426 99.3L1395.4 89.9L1361 85.4L1341.8 85.3L1307.4 90L1288.3 95L1265.3 104L1238.5 118.4L1207.9 142.9L1188.8 163.4L1169.2 193.5L1158.2 217.1L1149.8 243.2L1144.5 277.7L1141.6 281.5L1135.2 283.4L1066.4 283.3L1061.4 277.7L1064 247.1L1069.4 220.3L1084.5 174.4L1108.5 130.8L1139.1 91.7L1179.7 55.8L1209.6 36.7L1230.9 25.7L1276.8 9.7L1318.9 1.8ZM18.1 325.6L87 325.5L1372.4 325.5L1383.7 327.4L1391.6 335.4L1393.2 346.5L1387.7 356.2L1035.8 750.1L739.7 1084.9L738.9 1800.3L741.2 1804.9L748.8 1806L1001.3 1807L1012.8 1813.9L1019 1827.1L1018.4 1853.9L1015 1861.5L1009 1867.6L1001.3 1871.1L989.9 1871.8L400.7 1872L385.4 1868.9L377.6 1861.5L373.7 1850.1L374.9 1823.3L382.7 1811.8L393 1806.9L645.5 1805.9L653.2 1802.9L653.4 1084.9L4.2 354.2L0 346.5L0 338.9L4.6 331.2L10.5 326.9Z';
const WORDMARK_PATH = 'M2587.4 1686Q2438.4 1686 2326.4 1611Q2214.4 1536 2151.9 1407Q2089.4 1278 2089.4 1116Q2089.4 951 2152.9 822.5Q2216.4 694 2331.4 620Q2446.4 546 2601.4 546Q2755.4 546 2860.4 621Q2965.4 696 3019.4 825Q3073.4 954 3073.4 1116Q3073.4 1278 3018.9 1407Q2964.4 1536 2856.4 1611Q2748.4 1686 2587.4 1686ZM2631.4 1444Q2722.4 1444 2776.9 1403Q2831.4 1362 2855.4 1288Q2879.4 1214 2879.4 1116Q2879.4 1018 2855.4 944Q2831.4 870 2778.9 829Q2726.4 788 2641.4 788Q2550.4 788 2491.9 832.5Q2433.4 877 2405.4 951.5Q2377.4 1026 2377.4 1116Q2377.4 1207 2404.4 1281.5Q2431.4 1356 2487.4 1400Q2543.4 1444 2631.4 1444ZM2879.4 1656L2879.4 916L2845.4 916L2845.4 216L3119.4 216L3119.4 1656L2879.4 1656ZM3304.2 1656L3304.2 576L3544.2 576L3544.2 840L3518.2 806Q3539.2 750 3574.2 704Q3609.2 658 3660.2 628Q3699.2 604 3745.2 590.5Q3791.2 577 3840.2 573.5Q3889.2 570 3938.2 576L3938.2 830Q3893.2 816 3833.7 820.5Q3774.2 825 3726.2 848Q3678.2 870 3645.2 906.5Q3612.2 943 3595.2 992.5Q3578.2 1042 3578.2 1104L3578.2 1656L3304.2 1656ZM4053 426L4053 186L4325 186L4325 426L4053 426ZM4053 1656L4053 576L4325 576L4325 1656L4053 1656ZM5265.7 1656L5265.7 1146Q5265.7 1109 5261.7 1051.5Q5257.7 994 5236.7 936Q5215.7 878 5168.2 839Q5120.7 800 5033.7 800Q4998.7 800 4958.7 811Q4918.7 822 4883.7 853.5Q4848.7 885 4826.2 946Q4803.7 1007 4803.7 1108L4647.7 1034Q4647.7 906 4699.7 794Q4751.7 682 4856.2 613Q4960.7 544 5119.7 544Q5246.7 544 5326.7 587Q5406.7 630 5451.2 696Q5495.7 762 5514.7 833.5Q5533.7 905 5537.7 964Q5541.7 1023 5541.7 1050L5541.7 1656L5265.7 1656ZM4527.7 1656L4527.7 576L4769.7 576L4769.7 934L4803.7 934L4803.7 1656L4527.7 1656ZM5704.5 1656L5706.5 216L5982.5 216L5982.5 1096L6348.5 576L6684.5 576L6294.5 1116L6710.5 1656L6356.5 1656L5982.5 1136L5982.5 1656L5704.5 1656ZM6675.2 1654L6675.2 1418L7279.2 882Q7347.2 822 7375.2 769Q7403.2 716 7403.2 670Q7403.2 604 7376.2 552.5Q7349.2 501 7300.2 471.5Q7251.2 442 7185.2 442Q7116.2 442 7063.7 473.5Q7011.2 505 6982.2 556.5Q6953.2 608 6955.2 668L6675.2 668Q6675.2 520 6740.2 412Q6805.2 304 6921.2 245Q7037.2 186 7191.2 186Q7332.2 186 7443.7 247.5Q7555.2 309 7619.2 419Q7683.2 529 7683.2 674Q7683.2 781 7653.2 851.5Q7623.2 922 7564.2 981.5Q7505.2 1041 7419.2 1116L7029.2 1458L7007.2 1398L7683.2 1398L7683.2 1654L6675.2 1654Z';
const VIEW_WIDTH = 7683.2;
const VIEW_HEIGHT = 1872;
// Matches the native splash exactly: app.json expo-splash-screen imageWidth 288dp, and the lockup spans 50% of
// assets/splash-icon.png (inside Android 12's 192dp splash icon circle), centred in the window on the same white.
const WIDTH = 288 * 0.5;
const HEIGHT = (WIDTH * VIEW_HEIGHT) / VIEW_WIDTH;

/** The brand martini glass on its own (the icon half of the lockup), sized by height. */
export function BrandGlass({ color = colors.ink, size = 24 }: { color?: string; size?: number }) {
  return <Svg accessibilityElementsHidden importantForAccessibility="no" width={(size * 1640.2) / VIEW_HEIGHT} height={size} viewBox={`0 0 1640.2 ${VIEW_HEIGHT}`}>
    <Path d={ICON_PATH} fill={color} />
  </Svg>;
}

export function BootLockup({ color = colors.ink, width = WIDTH }: { color?: string; width?: number }) {
  return (
    <Svg accessibilityLabel="drink2" accessibilityRole="image" width={width} height={(width * VIEW_HEIGHT) / VIEW_WIDTH} viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}>
      <Path d={ICON_PATH} fill={color} />
      <Path d={WORDMARK_PATH} fill={color} />
    </Svg>
  );
}

// The wordmark's own ink box inside the lockup's coordinate space (from the "d" bowl to the "2", "i" dot to baseline).
const WORDMARK_BOX = { x: 2089.4, y: 186, width: 5593.8, height: 1500 } as const;

/** The "drink2" wordmark alone, without the glass, sized by cap-to-baseline height. */
export function BrandWordmark({ color = colors.ink, height = 18 }: { color?: string; height?: number }) {
  const { x, y, width, height: boxHeight } = WORDMARK_BOX;
  return (
    <Svg accessibilityLabel="drink2" accessibilityRole="image" width={(height * width) / boxHeight} height={height} viewBox={`${x} ${y} ${width} ${boxHeight}`}>
      <Path d={WORDMARK_PATH} fill={color} />
    </Svg>
  );
}

/** The martini glass outline and its box (1640.2 wide x 1872 tall), for drawing it inside another SVG. */
export const BRAND_GLASS = { path: ICON_PATH, width: 1640.2, height: VIEW_HEIGHT } as const;

let nativeSplashHidden = false;
/** Lifts the native splash that index.ts holds up. Idempotent; the native splash fades out over what is drawn. */
export function hideNativeSplash() {
  if (nativeSplashHidden) return;
  nativeSplashHidden = true;
  try { SplashScreen.hide(); } catch { /* no native splash module */ }
}

// The launch screens show the wordmark alone, at the size and centre it has inside the full lockup: assets/splash-icon.png
// is this same outline, 512/7683.2 of the lockup's units per pixel on its 1024px canvas, centred.
const BOOT_WORDMARK_HEIGHT = (WIDTH * WORDMARK_BOX.height) / VIEW_WIDTH;

/** The JS continuation of the native splash: same background, same wordmark, same place. */
export function BootScreen() {
  // Only a slow start earns a spinner; a normal launch is the lockup alone, exactly like the native splash.
  const [slow, setSlow] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setSlow(true), 1500); return () => clearTimeout(timer); }, []);
  return (
    // The native splash stays up until this identical screen has laid out, so the hand-off is invisible.
    <View style={styles.screen} onLayout={hideNativeSplash}>
      <StatusBar style="dark" />
      <BrandWordmark height={BOOT_WORDMARK_HEIGHT} />
      {slow ? <ActivityIndicator color={colors.faint} size="small" style={styles.spinner} /> : null}
    </View>
  );
}

/**
 * Once everything on the first screen is in (lib/launchSettle), how long its pieces get to finish rising into place;
 * the longest the curtain ever waits after the app exists (a slow or failed read never holds the app back); and how
 * long it takes to lift.
 */
const CURTAIN_SETTLE_MS = 420;
const CURTAIN_LIMIT_MS = 2200;
const CURTAIN_LIFT_MS = 280;

/**
 * The boot screen, kept on over the app for its first moments. The first screen is built, read and laid out in the
 * busiest second the app ever has, and its cards (a live event, the recap, stayovers, alerts) each arrive when their
 * own read comes back: revealed straight away, that showed as a stutter and then as pieces turning up one by one.
 * So the lockup stays exactly where the splash left it until the screen underneath has everything and has settled,
 * then fades away in one clean move (on the UI thread). `lift`: the app underneath exists.
 */
export function LaunchCurtain({ lift, onLifted }: { lift: boolean; onLifted: () => void }) {
  const opacity = useRef(new Animated.Value(1)).current;
  const [lifting, setLifting] = useState(false);
  const lifted = useRef(onLifted); lifted.current = onLifted;
  useEffect(() => {
    if (!lift) return;
    let live = true;
    let settle: ReturnType<typeof setTimeout> | null = null;
    const go = () => {
      if (!live) return;
      live = false;
      if (settle) clearTimeout(settle);
      clearTimeout(limit);
      off();
      closeLaunch();
      setLifting(true);
      Animated.timing(opacity, { toValue: 0, duration: CURTAIN_LIFT_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false })
        .start(() => lifted.current());
    };
    // Settled means nothing is held and nothing new has been for a moment: a read coming back can start another.
    const check = () => {
      if (settle) { clearTimeout(settle); settle = null; }
      if (launchSettled()) settle = setTimeout(go, CURTAIN_SETTLE_MS);
    };
    const off = subscribeLaunch(check);
    const limit = setTimeout(go, CURTAIN_LIMIT_MS);
    check();
    return () => { live = false; if (settle) clearTimeout(settle); clearTimeout(limit); off(); };
  }, [lift, opacity]);
  return <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents={lifting ? 'none' : 'auto'} style={[StyleSheet.absoluteFill, styles.screen, styles.curtain, { opacity }]}>
    <BootLockup />
  </Animated.View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  curtain: { zIndex: 150 },
  // Absolutely placed so it never nudges the lockup off the splash's centre.
  spinner: { position: 'absolute', top: '50%', marginTop: HEIGHT / 2 + 36 },
});
