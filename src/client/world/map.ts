import { Vector3 } from 'three';

import type { MapPoint } from '../../shared/protocol.ts';

/** The traverse map covers 614 x 760 world units: the size the routes were traced on. */
export const MAP_SIZE = { width: 614, depth: 760 } as const;

/** The source image is 800 px tall and starts with a white title band that is cropped away. */
export const MAP_IMAGE = {
  url: '/img/mars_opportunity_map_1.png',
  height: 800,
  titleBand: 27,
} as const;

/** Where the origin of the stored routes sits on the map. */
export const MAP_OFFSET = { x: 13, y: -14 } as const;

/** The landing site, in map space. Every mission starts here. */
export const MISSION_START: MapPoint = { x: 238.8, y: 62.44 };

/** One map unit is 11.48 m on Mars. */
export const METERS_PER_UNIT = 11.48;

/** Map space (x to the east, y to the south) to world space (y is up). */
export function toWorld(point: MapPoint, height = 0, target = new Vector3()): Vector3 {
  return target.set(point.x + MAP_OFFSET.x, height, point.y + MAP_OFFSET.y);
}

/** World space back to map space, rounded like the original rover reported it. */
export function toMap(position: Vector3): MapPoint {
  return {
    x: Number((position.x - MAP_OFFSET.x).toFixed(2)),
    y: Number((position.z - MAP_OFFSET.y).toFixed(2)),
  };
}
