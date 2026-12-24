import {
  BoxGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PointLight,
  RingGeometry,
  type BufferGeometry,
  type Material,
  type Vector3,
} from 'three';

/** The model is built around 9 units long and then scaled up to read well on the map. */
const SCALE = 1.5;
const WHEEL_RADIUS = 1.1;
/** How fast the rover turns towards a new heading. Higher is snappier. */
const TURN_RATE = 9;
const FLASH_INTENSITY = 900;
const FLASH_FADE_PER_SECOND = 5;
const LOCATOR_PERIOD_SECONDS = 1.8;

export interface Rover {
  readonly object: Group;
  /** Puts the rover somewhere at once, with no turning animation. */
  place(position: Vector3, heading: number): void;
  /** Drives the rover to `position`, turning smoothly towards `heading` when there is one. */
  driveTo(position: Vector3, heading: number | null, deltaSeconds: number): void;
  /** Fires the camera flash on the mast. */
  flash(): void;
  /** Advances the flash and the locator ring. Call once per frame. */
  animate(deltaSeconds: number): void;
}

function shortestTurn(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

export function createRover(): Rover {
  const object = new Group();
  const model = new Group();
  model.scale.setScalar(SCALE);
  object.add(model);

  const foil = new MeshStandardMaterial({ color: 0xc9a227, metalness: 0.8, roughness: 0.4 });
  const shell = new MeshStandardMaterial({ color: 0xd9d2c5, metalness: 0.2, roughness: 0.6 });
  const solarCell = new MeshStandardMaterial({
    color: 0x1b2a6b,
    metalness: 0.6,
    roughness: 0.35,
    emissive: 0x0a1030,
  });
  const rubber = new MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.9, flatShading: true });
  const glass = new MeshStandardMaterial({ color: 0x111111, metalness: 0.9, roughness: 0.2 });

  function part(
    geometry: BufferGeometry,
    material: Material,
    x: number,
    y: number,
    z: number,
    parent: Group = model,
  ): Mesh {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  }

  // Body and solar deck. The rover drives towards +Z.
  part(new BoxGeometry(4.4, 1.2, 6.4), foil, 0, 2.6, 0);
  part(new BoxGeometry(7.6, 0.25, 7.6), solarCell, 0, 3.4, 0);
  part(new BoxGeometry(3, 0.2, 4.4), solarCell, 5, 3.4, -1);
  part(new BoxGeometry(3, 0.2, 4.4), solarCell, -5, 3.4, -1);
  part(new BoxGeometry(5, 0.2, 2.6), solarCell, 0, 3.4, -4.9);

  // Rocker-bogie suspension with six wheels.
  const wheels: Group[] = [];
  const wheelGeometry = new CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.9, 10);
  for (const side of [-1, 1]) {
    part(new BoxGeometry(0.25, 0.25, 6.6), shell, side * 2.9, 1.9, 0);
    for (const z of [-3.2, 0, 3.2]) {
      const axle = new Group();
      axle.position.set(side * 3.4, WHEEL_RADIUS, z);
      part(wheelGeometry, rubber, 0, 0, 0, axle).rotation.z = Math.PI / 2;
      model.add(axle);
      wheels.push(axle);
    }
  }

  // Camera mast, with the two lenses looking ahead.
  part(new CylinderGeometry(0.18, 0.18, 3.4, 8), shell, 1.6, 5.2, 2.4);
  part(new BoxGeometry(1.6, 0.6, 0.6), shell, 1.6, 7, 2.4);
  for (const x of [1.2, 2]) {
    part(new CylinderGeometry(0.16, 0.16, 0.2, 12), glass, x, 7, 2.75).rotation.x = Math.PI / 2;
  }

  // High-gain dish and low-gain antenna.
  part(new CylinderGeometry(1, 1, 0.12, 20), shell, -1.8, 4.7, -1.2).rotation.set(0.5, 0, 0.3);
  part(new CylinderGeometry(0.06, 0.06, 1.2, 6), shell, -1.8, 4, -1.2);
  part(new CylinderGeometry(0.05, 0.05, 2.4, 6), shell, -2.6, 4.7, 1.5);

  const flashLight = new PointLight(0xffffff, 0, 90);
  flashLight.position.set(1.6, 7, 3.2);
  model.add(flashLight);

  // A pulsing ring on the ground, so the rover is easy to find from far away.
  const locatorMaterial = new MeshBasicMaterial({
    color: 0xff8a4c,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  const locator = new Mesh(new RingGeometry(9, 10, 48), locatorMaterial);
  locator.rotation.x = -Math.PI / 2;
  locator.position.y = 0.3;
  object.add(locator);

  let heading = 0;
  let pulse = 0;

  return {
    object,

    place(position, newHeading) {
      object.position.copy(position);
      heading = newHeading;
      object.rotation.y = heading;
    },

    driveTo(position, newHeading, deltaSeconds) {
      const spin = object.position.distanceTo(position) / (WHEEL_RADIUS * SCALE);
      for (const wheel of wheels) wheel.rotation.x += spin;
      object.position.copy(position);

      if (newHeading === null) return;
      heading += shortestTurn(heading, newHeading) * (1 - Math.exp(-TURN_RATE * deltaSeconds));
      object.rotation.y = heading;
    },

    flash() {
      flashLight.intensity = FLASH_INTENSITY;
    },

    animate(deltaSeconds) {
      flashLight.intensity *= Math.exp(-FLASH_FADE_PER_SECOND * deltaSeconds);
      if (flashLight.intensity < 1) flashLight.intensity = 0;

      pulse = (pulse + deltaSeconds / LOCATOR_PERIOD_SECONDS) % 1;
      locator.scale.setScalar(1 + pulse * 0.9);
      locatorMaterial.opacity = 0.7 * (1 - pulse);
    },
  };
}
