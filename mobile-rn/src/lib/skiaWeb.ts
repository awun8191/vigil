/**
 * Web-only CanvasKit bootstrap for React Native Skia.
 *
 * Metro resolves this file on the web target and `skiaWeb.native.ts` on
 * device builds, so the CanvasKit glue never ships inside the APK.
 */
import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';

export function initSkiaWeb(): Promise<void> {
  // Failure is not fatal: BackgroundCanvas falls back to a flat sky plate.
  return LoadSkiaWeb().catch(() => undefined);
}
