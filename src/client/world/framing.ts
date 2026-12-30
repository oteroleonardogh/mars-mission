import { Vector3, type Box3 } from 'three';

/**
 * From the target to the camera. Equal parts of each axis is the isometric angle: 45 degrees of
 * yaw and 35.264 of elevation. From the south-east, the labels of the map read
 * left to right and the panels of the page leave the whole route in sight.
 */
export const ISOMETRIC_DIRECTION = new Vector3(1, 1, 1).normalize();

/** The free space around the map, as a share of the window. */
const MARGIN = 0.03;

/**
 * A window shorter than the buttons would leave no room at all: the zoom would be zero or
 * negative, and the camera would end up at NaN.
 */
const MIN_FREE_HEIGHT = 1;

const FORWARD = ISOMETRIC_DIRECTION.clone().negate();
const RIGHT = new Vector3().crossVectors(FORWARD, new Vector3(0, 1, 0)).normalize();
const UP = new Vector3().crossVectors(RIGHT, FORWARD);

export interface WindowSize {
  width: number;
  height: number;
  /** Height of the strip at the bottom that is kept free for the buttons. */
  bottomInset: number;
}

export interface Framing {
  /** The point on the ground (y = 0) in the middle of the window. */
  target: Vector3;
  /** Pixels per map unit. */
  zoom: number;
}

/** How long the box looks along one direction of the screen, in map units. */
function extentAlong(size: Vector3, axis: Vector3): number {
  return size.x * Math.abs(axis.x) + size.y * Math.abs(axis.y) + size.z * Math.abs(axis.z);
}

/** The closest isometric view that shows the whole box above the buttons. */
export function frameBox(box: Box3, view: WindowSize): Framing {
  const size = box.getSize(new Vector3());
  const freeHeight = Math.max(view.height - view.bottomInset, MIN_FREE_HEIGHT);
  const share = 1 - 2 * MARGIN;
  const zoom = Math.min(
    (view.width * share) / extentAlong(size, RIGHT),
    (freeHeight * share) / extentAlong(size, UP),
  );

  const target = box.getCenter(new Vector3()).addScaledVector(UP, -view.bottomInset / 2 / zoom);
  // Sliding along the line of sight does not change the picture.
  target.addScaledVector(FORWARD, -target.y / FORWARD.y);
  return { target, zoom };
}
