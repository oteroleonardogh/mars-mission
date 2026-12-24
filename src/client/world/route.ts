import { Group, Vector3 } from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import type { LineMaterial } from 'three/addons/lines/LineMaterial.js';

import type { MapPoint } from '../../shared/protocol.ts';
import { toWorld } from './map.ts';
import type { HeightAt } from './relief.ts';

/** How far above the surface each line is drawn. */
const PLANNED_HEIGHT = 0.15;
const TRAVELLED_HEIGHT = 0.25;
/**
 * Both lines are cut into pieces this long: short enough to follow the relief, and for the
 * travelled line to never lag far behind the rover.
 */
const TRAIL_PIECE = 1.5;

export interface LegMaterials {
  planned: LineMaterial;
  travelled: LineMaterial;
}

/** One `move` instruction: the route to drive and the lines that draw it. */
export interface Leg {
  readonly object: Group;
  /** Length of the route on the flat map, in map units. */
  readonly length: number;
  /**
   * Moves `position` to the point at `progress` (0 to 1) of the route, on the surface.
   * Returns the heading there in radians, or null when the route goes nowhere.
   */
  sample(progress: number, position: Vector3): number | null;
  /** Highlights the part of the route that was already driven. */
  showProgress(progress: number): void;
  dispose(): void;
}

interface Segment {
  from: Vector3;
  to: Vector3;
  /** Distance driven before reaching `from`. */
  start: number;
  length: number;
  heading: number;
}

function toSegments(waypoints: MapPoint[]): Segment[] {
  const segments: Segment[] = [];
  let driven = 0;
  let from: Vector3 | undefined;

  for (const waypoint of waypoints) {
    const to = toWorld(waypoint);
    const length = from ? from.distanceTo(to) : 0;
    if (from && length > 0) {
      const heading = Math.atan2(to.x - from.x, to.z - from.z);
      segments.push({ from, to, start: driven, length, heading });
      driven += length;
    }
    if (!from || length > 0) from = to;
  }

  return segments;
}

const flatGround: HeightAt = () => 0;

export function createLeg(
  waypoints: MapPoint[],
  materials: LegMaterials,
  heightAt: HeightAt = flatGround,
): Leg {
  const segments = toSegments(waypoints);
  const length = segments.reduce((total, segment) => total + segment.length, 0);
  const object = new Group();
  const geometries: LineGeometry[] = [];

  function layOnSurface(points: Vector3[], lift: number): LineGeometry {
    const positions = points.flatMap(({ x, z }) => [x, heightAt(x, z) + lift, z]);
    return new LineGeometry().setPositions(positions);
  }


  // The pieces of the travelled line are revealed one by one.
  const trail: Vector3[] = [];
  const trailEnds: number[] = [];
  let revealed = 0;
  let travelled: Line2 | undefined;

  const first = segments[0];
  if (first) {
    trail.push(first.from);
    for (const segment of segments) {
      const pieces = Math.max(1, Math.ceil(segment.length / TRAIL_PIECE));
      for (let piece = 1; piece <= pieces; piece++) {
        const fraction = piece / pieces;
        trail.push(new Vector3().lerpVectors(segment.from, segment.to, fraction));
        trailEnds.push(segment.start + segment.length * fraction);
      }
    }

    const planned = layOnSurface(trail, PLANNED_HEIGHT);
    object.add(new Line2(planned, materials.planned));

    const driven = layOnSurface(trail, TRAVELLED_HEIGHT);
    driven.instanceCount = 0;
    travelled = new Line2(driven, materials.travelled);
    object.add(travelled);
    geometries.push(planned, driven);
  }

  return {
    object,
    length,

    sample(progress, position) {
      const target = Math.min(Math.max(progress, 0), 1) * length;
      let last: Segment | undefined;

      for (const segment of segments) {
        last = segment;
        if (target <= segment.start + segment.length) {
          position.lerpVectors(segment.from, segment.to, (target - segment.start) / segment.length);
          position.setY(heightAt(position.x, position.z));
          return segment.heading;
        }
      }

      if (!last) return null;
      position.copy(last.to).setY(heightAt(last.to.x, last.to.z));
      return last.heading;
    },

    showProgress(progress) {
      if (!travelled) return;
      const target = progress * length;
      // A finished leg shows every piece, whatever rounding did to the last distance.
      while (
        revealed < trailEnds.length &&
        (progress >= 1 || (trailEnds[revealed] ?? Infinity) <= target)
      ) {
        revealed++;
      }
      travelled.geometry.instanceCount = revealed;
    },

    dispose() {
      object.removeFromParent();
      for (const geometry of geometries) geometry.dispose();
    },
  };
}
