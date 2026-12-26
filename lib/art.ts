// The only image assets left are the hand-shape line drawings on the pattern
// chips (public/art/gestures). They are drawn through a CSS mask so they take
// the text colour in either theme. Bump ART_VERSION when one changes: the CDN
// caches by URL.

export const ART_VERSION = 2;

export function gestureArt(gesture: string): string {
  return `/art/gestures/${gesture}.webp?v=${ART_VERSION}`;
}
