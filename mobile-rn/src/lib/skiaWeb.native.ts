/**
 * Native Skia needs no bootstrap: CanvasKit symbols come from the linked
 * native library. Metro resolves this file for device builds.
 */
export function initSkiaWeb(): Promise<void> {
  return Promise.resolve();
}
