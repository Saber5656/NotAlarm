const LARGE_TEXT_SCALE = 1.3;

export interface ScreenScrollPolicy {
  scroll: boolean;
  minHeight: number;
  /**
   * At large text the bedside guidance can need most of a small screen, so it
   * scrolls with the content instead of being pinned below it.
   */
  guidanceInline: boolean;
}

export function isLargeText(fontScale: number): boolean {
  return fontScale > LARGE_TEXT_SCALE;
}

// The load-failure card holds the only way to reset, so it must scroll on
// short viewports; main and ringing screens stay fixed unless text is large.
export function getScreenScrollPolicy(input: {
  fontScale: number;
  viewportHeight: number;
  loadFailed: boolean;
  ringing: boolean;
}): ScreenScrollPolicy {
  const largeText = isLargeText(input.fontScale);
  const scroll = largeText || (input.loadFailed && !input.ringing);
  return {
    scroll,
    guidanceInline: largeText,
    minHeight: Math.max(
      input.viewportHeight,
      largeText ? Math.round(720 * Math.min(input.fontScale, 2)) : 0,
    ),
  };
}
