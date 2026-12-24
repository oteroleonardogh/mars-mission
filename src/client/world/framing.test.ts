import assert from 'node:assert/strict';
import { test } from 'node:test';

import { Box3, OrthographicCamera, Vector3 } from 'three';

import { frameBox, ISOMETRIC_DIRECTION } from './framing.ts';

const MAP = new Box3(new Vector3(0, -20, 25), new Vector3(614, 15, 760));
const WINDOWS = [
  [880, 650],
  [1440, 900],
  [1920, 1080],
  [900, 1400],
] as const;
const CONTROLS_HEIGHT = 60;

/** Where the corners of the map land, in pixels from the center of the window. */
function cornersOnScreen(width: number, height: number): Vector3[] {
  const view = frameBox(MAP, { width, height, bottomInset: CONTROLS_HEIGHT });
  const camera = new OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2, 1, 5000);
  camera.zoom = view.zoom;
  camera.position.copy(view.target).addScaledVector(ISOMETRIC_DIRECTION, 2000);
  camera.lookAt(view.target);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();

  const corners: Vector3[] = [];
  for (const x of [MAP.min.x, MAP.max.x]) {
    for (const y of [MAP.min.y, MAP.max.y]) {
      for (const z of [MAP.min.z, MAP.max.z]) {
        const corner = new Vector3(x, y, z).project(camera);
        corners.push(corner.set((corner.x * width) / 2, (corner.y * height) / 2, 0));
      }
    }
  }
  return corners;
}

test('the camera looks from the true isometric angle', () => {
  const { x, y, z } = ISOMETRIC_DIRECTION;
  assert.ok(Math.abs(Math.abs(x) - y) < 1e-9 && Math.abs(Math.abs(z) - y) < 1e-9);
});

for (const [width, height] of WINDOWS) {
  test(`the whole map fits and fills a ${width} x ${height} window`, () => {
    const corners = cornersOnScreen(width, height);
    const xs = corners.map((corner) => corner.x);
    const ys = corners.map((corner) => corner.y);
    const left = Math.min(...xs) + width / 2;
    const right = width / 2 - Math.max(...xs);
    const top = height / 2 - Math.max(...ys);
    const bottom = Math.min(...ys) + height / 2 - CONTROLS_HEIGHT;

    for (const margin of [left, right, top, bottom]) assert.ok(margin >= 0, 'nothing is cut');
    assert.ok(Math.abs(left - right) < 1, 'centered from side to side');
    assert.ok(Math.abs(top - bottom) < 1, 'centered above the controls');
    const tightest = Math.min((left + right) / width, (top + bottom) / (height - CONTROLS_HEIGHT));
    assert.ok(tightest < 0.08, 'one of the two directions is filled');
  });
}

test('a window shorter than the buttons still gives a usable view', () => {
  const view = frameBox(MAP, { width: 300, height: 40, bottomInset: CONTROLS_HEIGHT });

  assert.ok(Number.isFinite(view.zoom) && view.zoom > 0, `zoom ${view.zoom}`);
  assert.ok([view.target.x, view.target.y, view.target.z].every(Number.isFinite));
});
