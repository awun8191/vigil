/**
 * Skia background canvas — port of the `body` background in
 * `web/src/styles/tokens.css` plus the `AmbientBackground` horizon layer.
 * Four body layers: three radial glows over a 180deg linear sky
 * (`--bg-from` 0%, `--bg-mid` 36%, `--bg-to` 76%/100%).
 * Memoized per theme; theme switches cross-fade over 0.5s (the web
 * `background 0.5s` transition time). Grain is omitted: no cheap tiled
 * noise source is bundled in P1/P2.
 */
import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {
  Canvas,
  LinearGradient,
  Oval,
  RadialGradient,
  Rect,
  vec,
} from '@shopify/react-native-skia';
import { LinearGradient as ExpoLinearGradient } from 'expo-linear-gradient';
import { initSkiaWeb } from '@/lib/skiaWeb';
import type { ThemeTokens } from '@/theme/tokens';

type Size = { w: number; h: number };

function Layers({ colors, size }: { colors: ThemeTokens; size: Size }) {
  const { w, h } = size;
  if (w === 0 || h === 0) return null;
  const bgFrom = colors['bg-from'];
  const bgMid = colors['bg-mid'];
  const bgTo = colors['bg-to'];
  return (
    <>
      {/* Base 180deg linear sky */}
      <Rect x={0} y={0} width={w} height={h}>
        <LinearGradient
          start={vec(0, 0)}
          end={vec(0, h)}
          colors={[bgFrom, bgMid, bgTo, bgTo]}
          positions={[0, 0.36, 0.76, 1]}
        />
      </Rect>
      {/* Upper-left glow: ellipse 90%x45% at 18% 8% of bg-from */}
      <Oval x={0.18 * w - 0.45 * w} y={0.08 * h - 0.225 * h} width={0.9 * w} height={0.45 * h}>
        <RadialGradient
          c={vec(0.18 * w, 0.08 * h)}
          r={0.45 * w}
          colors={[bgFrom, 'transparent']}
          positions={[0, 0.7]}
        />
      </Oval>
      {/* Center cloud: ellipse 85%x50% at 82% 62%, cloud-1 to cloud-2 */}
      <Oval x={0.82 * w - 0.425 * w} y={0.62 * h - 0.25 * h} width={0.85 * w} height={0.5 * h}>
        <RadialGradient
          c={vec(0.82 * w, 0.62 * h)}
          r={0.425 * w}
          colors={[colors['cloud-1'], colors['cloud-2'], 'transparent']}
          positions={[0, 0.48, 0.78]}
        />
      </Oval>
      {/* Lower glow: ellipse 90%x45% at 24% 88% of bg-to at 65% */}
      <Oval
        x={0.24 * w - 0.45 * w}
        y={0.88 * h - 0.225 * h}
        width={0.9 * w}
        height={0.45 * h}
        opacity={0.65}
      >
        <RadialGradient
          c={vec(0.24 * w, 0.88 * h)}
          r={0.45 * w}
          colors={[bgTo, 'transparent']}
          positions={[0, 0.7]}
        />
      </Oval>
      {/* Horizon depth overlay at 40% (AmbientBackground layer 4) */}
      <Rect x={0} y={0} width={w} height={h} opacity={0.4} color={colors.horizon} />
    </>
  );
}

export function BackgroundCanvas({ colors }: { colors: ThemeTokens }) {
  if (Platform.OS === 'web') {
    return <WebBackground colors={colors} />;
  }
  return <NativeBackgroundCanvas colors={colors} />;
}

/**
 * Web-only sky: the same four body stops as the Skia layer
 * (`--bg-from` 0%, `--bg-mid` 36%, `--bg-to` 76%/100%). In the static web
 * export the Skia canvas mounted but stayed transparent (pixel samples were
 * body white at top-left, mid-left and bottom-centre), so the web target
 * paints this gradient instead. Native keeps the Skia path below untouched.
 */
function WebBackground({ colors }: { colors: ThemeTokens }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <ExpoLinearGradient
        colors={[colors['bg-from'], colors['bg-mid'], colors['bg-to'], colors['bg-to']]}
        locations={[0, 0.36, 0.76, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

function NativeBackgroundCanvas({ colors }: { colors: ThemeTokens }) {
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  const [previous, setPrevious] = useState<ThemeTokens | null>(null);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [webSkiaLoaded, setWebSkiaLoaded] = useState(Platform.OS !== 'web');
  const fade = useSharedValue(Platform.OS === 'web' ? 1 : 0);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => false);
  }, []);

  useEffect(() => {
    // Web only: CanvasKit must load before any Skia Canvas mounts. When the
    // wasm is missing the flat fallback below keeps the app on screen.
    if (Platform.OS !== 'web') return;
    let alive = true;
    void initSkiaWeb().finally(() => {
      if (alive) setWebSkiaLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const firstPaint = previous === null;

  useEffect(() => {
    // Web: skip the cross-fade and paint the incoming theme immediately.
    if (Platform.OS === 'web') {
      fade.value = 1;
      const t = setTimeout(() => setPrevious(colors), 0);
      return () => clearTimeout(t);
    }
    // Cross-fade the incoming theme over 0.5s (web transition time).
    fade.value = 0;
    fade.value = withTiming(1, { duration: reduceMotion ? 1 : 500 });
    const t = setTimeout(() => setPrevious(colors), reduceMotion ? 1 : 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colors]);

  const layers = useMemo(
    () => <Layers colors={colors} size={size} />,
    [colors, size],
  );
  const baseLayers = useMemo(
    () => <Layers colors={previous ?? colors} size={size} />,
    [previous, colors, size],
  );
  const fadeStyle = useAnimatedStyle(() => ({ opacity: firstPaint ? 1 : fade.value }));

  const canDraw =
    Platform.OS !== 'web' ||
    (webSkiaLoaded && (globalThis as { CanvasKit?: unknown }).CanvasKit !== undefined);

  if (!canDraw) {
    // Flat sky plate while CanvasKit loads or when the wasm is unavailable.
    return <View style={[StyleSheet.absoluteFill, { backgroundColor: colors['bg-mid'] }]} />;
  }

  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      <Canvas style={{ flex: 1 }}>{baseLayers}</Canvas>
      {!firstPaint && (
        <Animated.View style={[StyleSheet.absoluteFill, fadeStyle]}>
          <Canvas style={{ flex: 1 }}>{layers}</Canvas>
        </Animated.View>
      )}
    </View>
  );
}
