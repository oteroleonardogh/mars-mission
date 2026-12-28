import {
  ACESFilmicToneMapping,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  HemisphereLight,
  Mesh,
  Points,
  PointsMaterial,
  RingGeometry,
  Scene,
  Vector3,
  WebGLRenderer,
  type BufferAttribute,
} from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

import type { MapPoint } from '../../shared/protocol.ts';
import { deckOffset } from './egress.ts';
import { createGroundMarkMaterial, DRAW_ORDER } from './ground-mark.ts';
import { createLander } from './lander.ts';
import {
  LANDING_PHASE,
  LANDING_SECONDS,
  landingAt,
  type LandingPhase,
  type LandingState,
} from './landing.ts';
import { MISSION_START, toMap, toWorld } from './map.ts';
import { moveDurationMs, SPEED_FACTORS, type SpeedFactor } from './pace.ts';
import type { HeightAt } from './relief.ts';
import { createRover } from './rover.ts';
import { createLeg, type Leg, type LegMaterials } from './route.ts';
import { createTerrain } from './terrain.ts';
import { createTether } from './tether.ts';
import { createView, type View } from './view.ts';
import type { ZoomDirection } from './zoom.ts';

/** What the rover knows about its own drive. Distances are in map units. */
export interface Telemetry {
  /** Offset from the landing site: x grows to the east, y to the south. */
  offset: MapPoint;
  legLength: number;
  legTravelled: number;
  distanceFromStart: number;
}

/** A place in the window, in pixels from its top left corner. */
export interface ScreenPoint {
  x: number;
  y: number;
  /** False when the point is outside the window. */
  inside: boolean;
}

export interface LandingOptions {
  /** Goes straight to the end: the lander open and the rover on its deck. */
  skip: boolean;
  /** Called when each phase starts, in order. A skipped landing only has the last one. */
  onPhase: (phase: LandingPhase) => void;
  /** Runs once, when the rover is ready to drive, unless the world is reset first. */
  onLanded: () => void;
}

export interface World {
  /** Where the map is drawn. It listens for the drag and the wheel that move the view. */
  readonly canvas: HTMLCanvasElement;
  /** Goes back to the moment before the landing and forgets every leg. */
  reset(): void;
  /** Brings the rover down on the landing site and opens the lander around it. */
  land(options: LandingOptions): void;
  /** Turns the lander, while it is still coming down, so the rover can drive straight off it. */
  aimLander(waypoints: MapPoint[]): void;
  /**
   * Drives a route in `etaMs` at 1x speed, or longer when that would break the speed limit.
   * `onArrival` runs once, unless the world is reset first. Returns the length in map units.
   */
  drive(waypoints: MapPoint[], etaMs: number, onArrival: () => void): number;
  /** Fires the rover's camera flash. */
  takePicture(): void;
  setPaused(paused: boolean): void;
  /** Changes how fast the mission runs, also in the middle of a move. */
  setSpeed(factor: SpeedFactor): void;
  /**
   * Zooms in on the rover, or on the lander while it brings the rover down, and keeps it in the
   * middle. Or goes back to the whole map.
   */
  setFollowing(following: boolean): void;
  /** Moves the view one step in or out, like the wheel. */
  zoom(direction: ZoomDirection): void;
  /** Where the rover is, in map space. */
  location(): MapPoint;
  /** Where a point of the map, on the ground, is on screen in the latest frame. */
  project(point: MapPoint): ScreenPoint;
  /** Called on every frame with fresh numbers. */
  onTelemetry: ((telemetry: Telemetry) => void) | null;
  /** Called after every frame is drawn, to move what is laid over the map along with it. */
  onFrame: (() => void) | null;
}

interface ActiveLanding extends LandingOptions {
  /** Seconds at 1x speed. */
  elapsed: number;
  phase: LandingPhase | null;
}

interface ActiveLeg {
  leg: Leg;
  /** The ETA of the program, before the speed limit and the speed control. */
  etaMs: number;
  durationMs: number;
  elapsedMs: number;
  onArrival: () => void;
}

/** How much of the leg is done, from 0 to 1. A leg with no duration is done at once. */
function legProgress(active: ActiveLeg): number {
  return active.durationMs > 0 ? Math.min(active.elapsedMs / active.durationMs, 1) : 1;
}

/** From the north-west and low, like the light in the photo, so slopes stand out. */
const SUN_DIRECTION = new Vector3(-1, 1.05, -0.75).normalize();
const SUN_DISTANCE = 900;
/** The sharp shadow area covers what is on screen, between these half sizes in map units. */
const SHADOW_REACH = { min: 30, max: 620 } as const;
const LANDING_RING = { inner: 6.5, outer: 9.5, lift: 0.4, color: 0xff1f2e, opacity: 0.5 } as const;
/** Half the distance used to measure the slope under the rover. */
const SLOPE_STEP = 0.8;
/** Sharper than this, a screen costs a lot to draw and nobody sees the difference. */
const MAX_PIXEL_RATIO = 2;
const STAR_FIELD = { count: 900, width: 3000, height: 2000, distance: 4500 } as const;
/** The petals hide the inside until they are open this much. */
const ROVER_IN_SIGHT = 0.2;
/** A frame never advances the mission by more than this, even after the tab was in the background. */
const MAX_FRAME_SECONDS = 0.1;

/** Stars on a backdrop measured in pixels: it travels with the camera and never zooms. */
function createStars(): Points {
  const positions: number[] = [];
  for (let star = 0; star < STAR_FIELD.count; star++) {
    const x = (Math.random() - 0.5) * STAR_FIELD.width;
    const y = (Math.random() - 0.5) * STAR_FIELD.height;
    positions.push(x, y, 0);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  const material = new PointsMaterial({
    color: 0xffffff,
    size: 1.4,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.5,
  });
  const stars = new Points(geometry, material);
  stars.position.z = -STAR_FIELD.distance;
  return stars;
}

/** The landing site, marked like the red circle of the original map, painted on the ground. */
function createLandingSite(center: Vector3, heightAt: HeightAt): Mesh {
  const geometry = new RingGeometry(LANDING_RING.inner, LANDING_RING.outer, 64);
  geometry.rotateX(-Math.PI / 2).translate(center.x, 0, center.z);
  const positions = geometry.getAttribute('position') as BufferAttribute;
  for (let vertex = 0; vertex < positions.count; vertex++) {
    const ground = heightAt(positions.getX(vertex), positions.getZ(vertex));
    positions.setY(vertex, ground + LANDING_RING.lift);
  }
  const site = new Mesh(
    geometry,
    createGroundMarkMaterial(LANDING_RING.color, LANDING_RING.opacity),
  );
  site.renderOrder = DRAW_ORDER.GROUND_MARK;
  return site;
}

function createRenderer(): WebGLRenderer {
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  return renderer;
}

function createSun(): DirectionalLight {
  const sun = new DirectionalLight(0xfff1dc, 3.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = SUN_DISTANCE * 2;
  return sun;
}

/** The shadow area covers what is on screen, so shadows are as sharp as they can be. */
function pointSunAt(sun: DirectionalLight, { camera, target }: View): void {
  const visible = Math.hypot(camera.right, camera.top) / camera.zoom;
  const reach = Math.min(Math.max(visible, SHADOW_REACH.min), SHADOW_REACH.max);
  const frustum = sun.shadow.camera;
  frustum.left = frustum.bottom = -reach;
  frustum.right = frustum.top = reach;
  frustum.updateProjectionMatrix();
  // Slopes shade themselves in stripes unless the bias grows with the size of a shadow pixel.
  sun.shadow.normalBias = (reach / sun.shadow.mapSize.x) * 3;
  sun.target.position.copy(target);
  sun.position.copy(target).addScaledVector(SUN_DIRECTION, SUN_DISTANCE);
}

/** Loads the map and builds the scene. Rejects when WebGL or the map image is not available. */
export async function createWorld(container: HTMLElement): Promise<World> {
  const renderer = createRenderer();
  const terrain = await createTerrain(renderer);
  const { heightAt } = terrain;
  container.append(renderer.domElement);

  const scene = new Scene();
  scene.background = new Color(0x05060a);
  scene.add(terrain.object);

  scene.add(new HemisphereLight(0xffe2c4, 0x4a3024, 1.3));
  const sun = createSun();
  scene.add(sun, sun.target);

  const start = toWorld(MISSION_START);
  start.setY(heightAt(start.x, start.z));
  scene.add(createLandingSite(start, heightAt));

  /** What the rover drives on: the ground, with the open lander on top of it. */
  const surfaceAt: HeightAt = (x, z) =>
    heightAt(x, z) + deckOffset(Math.hypot(x - start.x, z - start.z));
  const tether = createTether(start, surfaceAt);
  scene.add(tether.object);

  const legMaterials: LegMaterials = {
    planned: new LineMaterial({ color: 0xf4e6dc, linewidth: 2 }),
    travelled: new LineMaterial({ color: 0xffd23f, linewidth: 3.5 }),
  };

  const up = new Vector3();
  /** Where the ground is clear, the lander next to it must not make the rover lean. */
  function isOnLander(x: number, z: number): boolean {
    return surfaceAt(x, z) > heightAt(x, z);
  }

  /** The direction square to a surface, which the rover leans with. */
  function upAt({ x, z }: Vector3, surface = isOnLander(x, z) ? surfaceAt : heightAt): Vector3 {
    const eastward = surface(x + SLOPE_STEP, z) - surface(x - SLOPE_STEP, z);
    const southward = surface(x, z + SLOPE_STEP) - surface(x, z - SLOPE_STEP);
    return up.set(-eastward, 2 * SLOPE_STEP, -southward).normalize();
  }

  const lander = createLander(start, upAt(start, heightAt).clone(), heightAt);
  scene.add(lander.object);
  /** Where every mission starts driving: in the middle of the open lander. */
  const deck = start.clone().setY(surfaceAt(start.x, start.z));

  const rover = createRover();
  scene.add(rover.object);

  const view = createView(renderer.domElement, terrain.bounds);
  const { camera } = view;
  const stars = createStars();
  scene.add(camera.add(stars));

  const legs: Leg[] = [];
  let active: ActiveLeg | null = null;
  let landing: ActiveLanding | null = null;
  let firstHeading = 0;
  let paused = false;
  let speed: SpeedFactor = SPEED_FACTORS[0];

  function resize(): void {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width === 0 || height === 0) return;

    renderer.setSize(width, height);
    view.resize(width, height);
    legMaterials.planned.resolution.set(width, height);
    legMaterials.travelled.resolution.set(width, height);
  }
  new ResizeObserver(resize).observe(container);
  resize();

  const position = deck.clone();

  function layRings(under: Vector3, deltaSeconds: number): void {
    const { x, y, z } = under;
    rover.layRings(upAt(under, heightAt), y - heightAt(x, z), deltaSeconds);
  }

  function showLanding(state: LandingState, deltaSeconds: number): void {
    lander.show(state, deltaSeconds);
    // Inside the closed lander the rover, and the rings around it, would stick out of the petals.
    const inSight = state.petals > ROVER_IN_SIGHT;
    if (!inSight) {
      rover.place(deck, firstHeading, upAt(deck));
      layRings(deck, Infinity);
    }
    rover.object.visible = inSight;
    rover.setUnfolded(state.unfolded);
  }
  showLanding(landingAt(0), 0);

  function advanceLanding(deltaSeconds: number): void {
    if (!landing || paused) return;

    const missionSeconds = deltaSeconds * speed;
    landing.elapsed += missionSeconds;
    const state = landingAt(landing.elapsed);
    showLanding(state, missionSeconds);

    const { phase, onPhase, onLanded } = landing;
    landing.phase = state.phase;
    // Before the callbacks, so what they start is not mistaken for a part of this landing.
    if (state.phase === LANDING_PHASE.LANDED) landing = null;
    if (state.phase !== phase) onPhase(state.phase);
    if (state.phase === LANDING_PHASE.LANDED) onLanded();
  }

  function advanceLeg(deltaSeconds: number): void {
    if (!active || paused) return;

    active.elapsedMs += deltaSeconds * 1000;
    const progress = legProgress(active);
    const heading = active.leg.sample(progress, position);
    rover.driveTo(position, heading, upAt(position), deltaSeconds);
    layRings(position, deltaSeconds);
    active.leg.showProgress(progress);

    if (progress >= 1) {
      const { onArrival } = active;
      active = null;
      onArrival();
    }
  }

  function readTelemetry(): Telemetry {
    const { position: roverAt } = rover.object;
    const here = toMap(roverAt);
    return {
      offset: { x: here.x - MISSION_START.x, y: here.y - MISSION_START.y },
      legLength: active?.leg.length ?? 0,
      legTravelled: active ? active.leg.length * legProgress(active) : 0,
      // On the map, whatever the hills in between.
      distanceFromStart: Math.hypot(roverAt.x - start.x, roverAt.z - start.z),
    };
  }

  let lastFrame = performance.now();

  renderer.setAnimationLoop((now) => {
    const deltaSeconds = Math.min((now - lastFrame) / 1000, MAX_FRAME_SECONDS);
    lastFrame = now;

    advanceLanding(deltaSeconds);
    advanceLeg(deltaSeconds);
    tether.stretchTo(rover.object.position);
    view.update(rover.object.visible ? rover.object.position : lander.deck, deltaSeconds);
    rover.animate(deltaSeconds, camera.zoom);
    stars.scale.setScalar(1 / camera.zoom);
    pointSunAt(sun, view);
    renderer.render(scene, camera);

    world.onTelemetry?.(readTelemetry());
    world.onFrame?.();
  });

  const projected = new Vector3();

  const world: World = {
    canvas: renderer.domElement,
    onTelemetry: null,
    onFrame: null,

    reset() {
      for (const leg of legs) leg.dispose();
      legs.length = 0;
      active = null;
      landing = null;
      firstHeading = 0;
      position.copy(deck);
      showLanding(landingAt(0), 0);
    },

    land(options) {
      landing = { ...options, elapsed: options.skip ? LANDING_SECONDS : 0, phase: null };
      // Shown right away, so a skipped landing never flashes its beginning.
      showLanding(landingAt(landing.elapsed), 0);
    },

    aimLander(waypoints) {
      const leg = createLeg(waypoints, legMaterials, surfaceAt);
      firstHeading = leg.sample(0, new Vector3()) ?? firstHeading;
      leg.dispose();
      lander.aim(firstHeading);
    },

    drive(waypoints, etaMs, onArrival) {
      const leg = createLeg(waypoints, legMaterials, surfaceAt);
      legs.push(leg);
      scene.add(leg.object);
      const durationMs = moveDurationMs(leg.length, etaMs, speed);
      active = { leg, etaMs, durationMs, elapsedMs: 0, onArrival };
      return leg.length;
    },

    takePicture() {
      rover.flash();
    },

    setPaused(nextPaused) {
      paused = nextPaused;
    },

    setSpeed(factor) {
      speed = factor;
      if (!active) return;
      // The rover stays where it is on the route; only the time left changes.
      const progress = legProgress(active);
      active.durationMs = moveDurationMs(active.leg.length, active.etaMs, factor);
      active.elapsedMs = progress * active.durationMs;
    },

    setFollowing(following) {
      view.setFollowing(following);
    },

    zoom(direction) {
      view.zoom(direction);
    },

    location() {
      return toMap(rover.object.position);
    },

    project(point) {
      toWorld(point, 0, projected);
      projected.setY(heightAt(projected.x, projected.z)).project(camera);
      // From -1..1 with y up to pixels with y down. The camera is as wide as the window, in pixels.
      return {
        x: (projected.x + 1) * camera.right,
        y: (1 - projected.y) * camera.top,
        inside: Math.abs(projected.x) <= 1 && Math.abs(projected.y) <= 1,
      };
    },
  };

  return world;
}
