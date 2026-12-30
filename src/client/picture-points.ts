/**
 * Groups the pictures by the point of the map where they were taken.
 * No three.js and no DOM in here, so it can be tested on its own.
 */
import type { MapPoint } from '../shared/protocol.ts';

export interface PicturePoint {
  /** The point as the rover reported it, already rounded to 2 decimals. */
  point: MapPoint;
  /** The numbers of the pictures taken here, in the order they were taken. */
  pictures: readonly number[];
}

/**
 * The points after one more picture. A new point goes last and no point ever moves, so the
 * position of a point in the list identifies it for the whole mission.
 */
export function addPictureAt(
  points: readonly PicturePoint[],
  point: MapPoint,
  picture: number,
): readonly PicturePoint[] {
  // The reported coordinates are rounded, so exactly the same point means exactly equal numbers.
  const known = points.findIndex((other) => other.point.x === point.x && other.point.y === point.y);
  if (known === -1) return [...points, { point, pictures: [picture] }];

  return points.map((other, index) =>
    index === known ? { ...other, pictures: [...other.pictures, picture] } : other,
  );
}
