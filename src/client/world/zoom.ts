/** How much bigger things get on screen with one step in, and smaller with one step out. */
export const ZOOM_STEP = 1.5;
/** A step glides to its zoom, covering about two thirds of what is left in this long. */
const EASE_SECONDS = 0.12;
/** Nearer to its goal than this ratio, the glide lands on it. */
const SETTLED_RATIO = 1.001;

export const ZOOM_DIRECTION = {
  IN: 'in',
  OUT: 'out',
} as const;

export type ZoomDirection = (typeof ZOOM_DIRECTION)[keyof typeof ZOOM_DIRECTION];

/** The farthest and the nearest the view may go, in pixels per map unit. */
export interface ZoomLimits {
  min: number;
  max: number;
}

/** The zoom after one step, kept inside the limits the wheel has too. */
export function stepZoom(zoom: number, direction: ZoomDirection, limits: ZoomLimits): number {
  const stepped = direction === ZOOM_DIRECTION.IN ? zoom * ZOOM_STEP : zoom / ZOOM_STEP;
  return Math.min(limits.max, Math.max(limits.min, stepped));
}

/**
 * The zoom one frame later on its way to `goal`. Zoom is a ratio, so it moves through its
 * logarithm: each moment covers the same share of what is left, and it never passes the goal.
 */
export function easeZoom(zoom: number, goal: number, deltaSeconds: number): number {
  // Going through the logarithm and back does not return the same number, so no time is no change.
  if (deltaSeconds <= 0) return zoom;
  const share = 1 - Math.exp(-deltaSeconds / EASE_SECONDS);
  const next = Math.exp(Math.log(zoom) + (Math.log(goal) - Math.log(zoom)) * share);
  const ratio = next > goal ? next / goal : goal / next;
  return ratio < SETTLED_RATIO ? goal : next;
}
