import {
  BoxGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PointLight,
  Quaternion,
  RingGeometry,
  Shape,
  Vector2,
  type BufferGeometry,
  type Material,
  type MeshBasicMaterial,
  Vector3,
} from 'three';

import { createGroundMarkMaterial, DRAW_ORDER } from './ground-mark.ts';
import { METERS_PER_UNIT } from './map.ts';

/**
 * Opportunity in meters, from the Mars Exploration Rover figures. The model is built at this size:
 * x to its left, y up, z ahead, with the origin on the ground below its middle.
 */
const LENGTH = 1.6;
const PANEL_SPAN = 2.3;
const MAST_TOP = 1.5;
const DECK_HEIGHT = 0.62;
const PANEL_THICKNESS = 0.025;
const BODY = { width: 0.5, height: 0.24, length: 0.85 } as const;
const WHEEL_RADIUS = 0.13;
const WHEEL_WIDTH = 0.16;
const TRACK = 1.2;
const WHEELBASE = LENGTH - 2 * WHEEL_RADIUS;
const TUBE_RADIUS = 0.022;
const MAST = { x: 0.2, z: 0.46, radius: 0.03 } as const;
const CAMERA_BAR = { width: 0.34, height: 0.09 } as const;

/**
 * At true scale the rover would be a seventh of a map pixel long, so it is drawn this much bigger.
 * The lander uses the same scale, so the two keep their true proportion.
 */
export const ROVER_EXAGGERATION = 10;
/** From meters of the model to map units. */
export const SCALE = ROVER_EXAGGERATION / METERS_PER_UNIT;

/** The rover as drawn, in map units. */
export const ROVER_SIZE = { length: LENGTH * SCALE, width: PANEL_SPAN * SCALE } as const;

/** How fast the rover turns towards a new heading. Higher is snappier. */
const TURN_RATE = 9;
/** Radians per second. Faster than this, the spokes of a small wheel seem to turn backwards. */
const MAX_SPIN_RATE = 9;
/** The flash lights the ground this many rover lengths around. */
const FLASH_REACH = ROVER_SIZE.length * 20;
/** Light fades with the square of the distance, so the intensity grows with the square of the size. */
const FLASH_INTENSITY = 80 * ROVER_SIZE.length ** 2;
const FLASH_FADE_PER_SECOND = 5;
const LOCATOR_PERIOD_SECONDS = 1.8;
/** The locator keeps this radius on screen, but never gets tighter than the rover itself. */
const LOCATOR_PIXELS = 13;
const LOCATOR_MIN_UNITS = ROVER_SIZE.width * 1.1;
const LOCATOR_COLOR = 0x7df9ff;
/** The ground shows through the steady ring, more so once the rover itself is easy to see. */
const LOCATOR_OPACITY = { far: 0.8, closeUp: 0.3 } as const;
const LOCATOR_LIFT = 0.25;
/** How far the pulse grows beyond the steady ring. */
const PULSE_GROWTH = 1.3;
/** How visible the pulse is when it starts, as a share of the steady ring. */
const PULSE_OPACITY = 0.8;
/** How quickly the rover leans with the slope. Higher is snappier. */
const LEAN_RATE = 8;
/** Folded for the flight, the side panels stand up on their hinges and the mast lies on the deck. */
const FOLDED_PANEL_ANGLE = Math.PI / 2;
const FOLDED_MAST_ANGLE = -Math.PI / 2;
const WING_HINGE = 0.52;

export interface Rover {
  readonly object: Group;
  /** Puts the rover somewhere at once, with no turning animation. `up` is square to the ground. */
  place(position: Vector3, heading: number, up: Vector3): void;
  /** Drives the rover to `position`, turning smoothly towards `heading` when there is one. */
  driveTo(position: Vector3, heading: number | null, up: Vector3, deltaSeconds: number): void;
  /**
   * Lays the locator rings on the ground, `drop` below the wheels: on the lander the rover stands
   * higher than the ground and leans with the ramp, and the rings do neither.
   */
  layRings(up: Vector3, drop: number, deltaSeconds: number): void;
  /** Folds the side panels and the mast as they travelled (0), or puts them out to drive (1). */
  setUnfolded(share: number): void;
  /** Fires the camera flash on the mast. */
  flash(): void;
  /** Advances the flash and the locator. Call once per frame with the pixels per map unit. */
  animate(deltaSeconds: number, zoom: number): void;
}

/** A side panel, on the hinge it folds around. */
interface Wing {
  hinge: Group;
  /** -1 on its right, 1 on its left. */
  side: number;
}

const VERTICAL = new Vector3(0, 1, 0);

/** How much of the way to a goal is covered in this time. A higher `rate` gets there sooner. */
function easing(rate: number, deltaSeconds: number): number {
  return 1 - Math.exp(-rate * deltaSeconds);
}

function shortestTurn(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

export function createRover(): Rover {
  const object = new Group();
  const chassis = new Group();
  const model = new Group();
  const rings = new Group();
  model.scale.setScalar(SCALE);
  object.add(chassis.add(model), rings);

  const foil = new MeshStandardMaterial({ color: 0xc9a227, metalness: 0.5, roughness: 0.45 });
  const shell = new MeshStandardMaterial({ color: 0xe4ded2, metalness: 0.1, roughness: 0.6 });
  const solarCell = new MeshStandardMaterial({
    color: 0x1c2c66,
    metalness: 0,
    roughness: 0.75,
  });
  const rubber = new MeshStandardMaterial({ color: 0x3a3a40, roughness: 0.9, flatShading: true });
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

  /** A straight tube between two points of the model. */
  function tube(from: Vector3, to: Vector3, radius = TUBE_RADIUS, parent: Group = model): void {
    const geometry = new CylinderGeometry(radius, radius, from.distanceTo(to), 8);
    const middle = new Vector3().lerpVectors(from, to, 0.5);
    const mesh = part(geometry, shell, middle.x, middle.y, middle.z, parent);
    mesh.quaternion.setFromUnitVectors(VERTICAL, to.clone().sub(from).normalize());
  }

  /** A joint of the model: what is added to it turns around this point. */
  function joint(x: number, y: number, z: number): Group {
    const group = new Group();
    group.position.set(x, y, z);
    model.add(group);
    return group;
  }

  const deck = joint(0, DECK_HEIGHT, 0);

  /** A flat solar panel at deck height, from its outline seen from above as [x, z] corners. */
  function panel(corners: [x: number, z: number][], parent: Group = deck): void {
    const outline = new Shape(corners.map(([x, z]) => new Vector2(x, z)));
    const geometry = new ExtrudeGeometry(outline, { depth: PANEL_THICKNESS, bevelEnabled: false });
    // The outline is drawn on x and y: lay it down so its y points ahead.
    part(geometry.rotateX(Math.PI / 2), solarCell, 0, PANEL_THICKNESS, 0, parent);
  }

  /**
   * The deck is one flat arrow of thin panels: the middle, two side wings and the rear wing.
   * Returns the wings, which fold.
   */
  function buildSolarPanels(): Wing[] {
    const wingTip = PANEL_SPAN / 2;
    const tail = -LENGTH / 2;
    panel([[-0.3, 0.62], [0.3, 0.62], [0.5, 0.3], [0.5, -0.4], [-0.5, -0.4], [-0.5, 0.3]]);
    const wings = [-1, 1].map((side) => {
      const hinge = joint(side * WING_HINGE, DECK_HEIGHT, 0);
      const reach = side * (wingTip - WING_HINGE);
      panel([[0, 0.28], [reach, 0.02], [reach, -0.4], [0, -0.4]], hinge);
      return { hinge, side };
    });
    panel([[-0.5, -0.42], [0.5, -0.42], [0.26, tail], [-0.26, tail]]);
    return wings;
  }

  function buildBody(): void {
    const middle = DECK_HEIGHT - BODY.height / 2;
    part(new BoxGeometry(BODY.width, BODY.height, BODY.length), foil, 0, middle, 0);
  }

  /**
   * Rocker-bogie suspension: on each side a rocker holds the front wheel and a bogie the other two.
   * Returns the six axles, which turn.
   */
  function buildWheels(): Group[] {
    const axles: Group[] = [];
    const wheelGeometry = new CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, WHEEL_WIDTH, 14);
    const frontWheel = WHEELBASE / 2;
    for (const side of [-1, 1]) {
      const x = side * (TRACK / 2 - WHEEL_WIDTH / 2 - TUBE_RADIUS);
      const pivot = new Vector3(x, 0.45, 0.12);
      const knee = new Vector3(x, 0.4, frontWheel);
      const bogie = new Vector3(x, 0.34, -frontWheel / 2);
      tube(new Vector3(0, pivot.y, pivot.z), pivot);
      tube(pivot, knee);
      tube(knee, new Vector3(x, WHEEL_RADIUS, frontWheel));
      tube(pivot, bogie);
      for (const z of [0, -frontWheel]) tube(bogie, new Vector3(x, WHEEL_RADIUS, z));

      for (const z of [frontWheel, 0, -frontWheel]) {
        const axle = new Group();
        axle.position.set((side * TRACK) / 2, WHEEL_RADIUS, z);
        part(wheelGeometry, rubber, 0, 0, 0, axle).rotation.z = Math.PI / 2;
        model.add(axle);
        axles.push(axle);
      }
    }
    return axles;
  }

  /**
   * Camera mast: a thin pole with a short bar on top, and two lenses looking ahead.
   * Returns the joint at its foot, where it folds.
   */
  function buildMast(): Group {
    const foot = joint(MAST.x, DECK_HEIGHT, MAST.z);
    const eyeLevel = MAST_TOP - CAMERA_BAR.height / 2;
    const barHeight = eyeLevel - DECK_HEIGHT;
    tube(new Vector3(), new Vector3(0, barHeight, 0), MAST.radius, foot);
    const bar = new BoxGeometry(CAMERA_BAR.width, CAMERA_BAR.height, CAMERA_BAR.height);
    part(bar, shell, 0, barHeight, 0, foot);
    for (const eye of [-0.12, 0.12]) {
      const lens = new CylinderGeometry(0.03, 0.03, 0.04, 12);
      part(lens, glass, eye, barHeight, 0.06, foot).rotation.x = Math.PI / 2;
    }
    return foot;
  }

  /** The high-gain antenna, a disc on its post, and the low-gain one, a stick. */
  function buildAntennas(): void {
    tube(new Vector3(-0.3, DECK_HEIGHT, -0.1), new Vector3(-0.3, 0.86, -0.1), 0.015);
    const disc = part(new CylinderGeometry(0.14, 0.14, 0.02, 24), shell, -0.3, 0.88, -0.1);
    disc.rotation.set(0.5, 0, 0.3);
    tube(new Vector3(-0.36, DECK_HEIGHT, 0.24), new Vector3(-0.36, 1.15, 0.24), 0.012);
  }

  const wings = buildSolarPanels();
  buildBody();
  const wheels = buildWheels();
  const mast = buildMast();
  buildAntennas();

  const flashLight = new PointLight(0xffffff, 0, FLASH_REACH);
  flashLight.position.set(MAST.x, MAST_TOP, MAST.z + CAMERA_BAR.height);
  model.add(flashLight);

  // A steady ring and a pulse, so the rover is easy to find when it is only a few pixels long.
  function ring(innerRadius: number): Mesh<RingGeometry, MeshBasicMaterial> {
    const mesh = new Mesh(
      new RingGeometry(innerRadius, 1, 64),
      createGroundMarkMaterial(LOCATOR_COLOR, LOCATOR_OPACITY.far),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = LOCATOR_LIFT;
    mesh.renderOrder = DRAW_ORDER.GROUND_MARK;
    rings.add(mesh);
    return mesh;
  }
  const locator = ring(0.82);
  const pulseRing = ring(0.9);

  let heading = 0;
  let pulse = 0;
  const lean = new Quaternion();

  function fadeFlash(deltaSeconds: number): void {
    flashLight.intensity *= Math.exp(-FLASH_FADE_PER_SECOND * deltaSeconds);
    if (flashLight.intensity < FLASH_INTENSITY / 1000) flashLight.intensity = 0;
  }

  function pulseLocator(deltaSeconds: number, zoom: number): void {
    pulse = (pulse + deltaSeconds / LOCATOR_PERIOD_SECONDS) % 1;
    const radius = Math.max(LOCATOR_PIXELS / zoom, LOCATOR_MIN_UNITS);
    // Far away the rings are wide and flat, and would sink into the hills if the ground could
    // hide them. Close up they are small, and lie on the ground like anything else.
    const closeUp = radius === LOCATOR_MIN_UNITS;
    locator.material.depthTest = closeUp;
    pulseRing.material.depthTest = closeUp;
    locator.material.opacity = closeUp ? LOCATOR_OPACITY.closeUp : LOCATOR_OPACITY.far;
    locator.scale.setScalar(radius);
    pulseRing.scale.setScalar(radius * (1 + pulse * PULSE_GROWTH));
    pulseRing.material.opacity = PULSE_OPACITY * (1 - pulse) * locator.material.opacity;
  }

  return {
    object,

    place(position, newHeading, up) {
      object.position.copy(position);
      heading = newHeading;
      model.rotation.y = heading;
      chassis.quaternion.setFromUnitVectors(VERTICAL, up);
    },

    driveTo(position, newHeading, up, deltaSeconds) {
      const rolled = object.position.distanceTo(position) / (WHEEL_RADIUS * SCALE);
      const spin = Math.min(rolled, MAX_SPIN_RATE * deltaSeconds);
      for (const wheel of wheels) wheel.rotation.x += spin;
      object.position.copy(position);
      lean.setFromUnitVectors(VERTICAL, up);
      chassis.quaternion.slerp(lean, easing(LEAN_RATE, deltaSeconds));

      if (newHeading === null) return;
      heading += shortestTurn(heading, newHeading) * easing(TURN_RATE, deltaSeconds);
      model.rotation.y = heading;
    },

    layRings(up, drop, deltaSeconds) {
      rings.position.y = -drop;
      // They lean with the ground, so on a slope they lie on it instead of cutting into it.
      lean.setFromUnitVectors(VERTICAL, up);
      rings.quaternion.slerp(lean, easing(LEAN_RATE, deltaSeconds));
    },

    setUnfolded(share) {
      const folded = 1 - share;
      for (const { hinge, side } of wings) hinge.rotation.z = side * folded * FOLDED_PANEL_ANGLE;
      mast.rotation.x = folded * FOLDED_MAST_ANGLE;
    },

    flash() {
      flashLight.intensity = FLASH_INTENSITY;
    },

    animate(deltaSeconds, zoom) {
      fadeFlash(deltaSeconds);
      pulseLocator(deltaSeconds, zoom);
    },
  };
}
