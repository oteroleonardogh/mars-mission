import { Vector3, type InterleavedBufferAttribute } from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

import type { HeightAt } from './relief.ts';

/** Enough pieces to follow the relief from one end of the map to the other. */
const PIECES = 320;
const LIFT = 0.35;
/** Below this distance, in map units, there is nothing to draw. */
const MIN_REACH = 0.01;

export interface Tether {
  readonly object: Line2;
  /** Stretches the line from the landing site to `end`. */
  stretchTo(end: Vector3): void;
}

/** The straight line from the landing site to the rover, laid on the ground. */
export function createTether(start: Vector3, heightAt: HeightAt): Tether {
  const geometry = new LineGeometry().setPositions(new Array<number>((PIECES + 1) * 3).fill(0));
  // Each piece stores both of its ends in one shared buffer, which is rewritten in place.
  const starts = geometry.getAttribute('instanceStart') as InterleavedBufferAttribute;
  const stops = geometry.getAttribute('instanceEnd') as InterleavedBufferAttribute;

  const object = new Line2(geometry, new LineMaterial({ color: 0x30d030, linewidth: 2 }));
  // The bounds are not kept up to date, so the line must not be culled by them.
  object.frustumCulled = false;
  const from = new Vector3();
  const to = new Vector3();

  function place(point: Vector3, end: Vector3, piece: number): Vector3 {
    point.lerpVectors(start, end, piece / PIECES);
    return point.setY(heightAt(point.x, point.z) + LIFT);
  }

  return {
    object,
    stretchTo(end) {
      object.visible = Math.hypot(end.x - start.x, end.z - start.z) > MIN_REACH;
      if (!object.visible) return;

      place(from, end, 0);
      for (let piece = 0; piece < PIECES; piece++) {
        place(to, end, piece + 1);
        starts.setXYZ(piece, from.x, from.y, from.z);
        stops.setXYZ(piece, to.x, to.y, to.z);
        from.copy(to);
      }
      starts.data.needsUpdate = true;
    },
  };
}
