export interface ViewportInfo {
  innerWidth: number;
  innerHeight: number;
  screenWidth: number;
  screenHeight: number;
  /** navigator.standalone: true only for an iOS web app opened from the home screen. */
  iosStandalone: boolean;
}

/** Largest gap treated as the iOS bug; status bars are at most about 62 points high. */
const MAX_GAP = 100;

/**
 * iOS home screen apps can get a layout viewport shorter than the screen by the height of the
 * status bar, which leaves an empty strip at the bottom. Returns the full height to use there, or
 * null outside such apps.
 *
 * The height is returned even when there is no gap: once the page is that tall, iOS enlarges the
 * viewport to match. Dropping the height then would shrink it again and make the view flicker.
 */
export function fullScreenHeight(v: ViewportInfo): number | null {
  if (!v.iosStandalone) return null;
  // iOS reports screen dimensions in portrait regardless of rotation.
  const long = Math.max(v.screenWidth, v.screenHeight);
  const short = Math.min(v.screenWidth, v.screenHeight);
  const landscape = v.innerWidth > v.innerHeight;
  if (v.innerWidth !== (landscape ? long : short)) return null;
  const height = landscape ? short : long;
  const gap = height - v.innerHeight;
  return gap >= 0 && gap <= MAX_GAP ? height : null;
}

export function applyFullScreenHeight(): void {
  const height = fullScreenHeight({
    innerWidth,
    innerHeight,
    screenWidth: screen.width,
    screenHeight: screen.height,
    iosStandalone: (navigator as { standalone?: boolean }).standalone === true,
  });
  const { style } = document.documentElement;
  if (height === null) style.removeProperty('--app-height');
  else style.setProperty('--app-height', `${height}px`);
}
