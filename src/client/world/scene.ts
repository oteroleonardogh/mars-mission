import {
  ACESFilmicToneMapping,
  BoxGeometry,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  RingGeometry,
  Scene,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

import type { MapPoint } from '../../shared/protocol.ts';
import { MAP_IMAGE, MAP_SIZE, MISSION_START, toMap, toWorld } from './map.ts';
import { createRover } from './rover.ts';
import { createLeg, type Leg, type LegMaterials } from './route.ts';

/** What the rover knows about its own drive. Distances are in map units. */
export interface Telemetry {
  /** Offset from the landing site: x grows to the east, y to the south. */
  offset: MapPoint;
  legLength: number;
  legTravelled: number;
  distanceFromStart: number;
}

export interface World {
  /** Puts the rover back on the landing site and forgets every leg. */
  reset(): void;
  /** Drives a route in `etaMs`. `onArrival` runs once, unless the world is reset first. */
  drive(waypoints: MapPoint[], etaMs: number, onArrival: () => void): void;
  /** Fires the rover's camera flash. */
  takePicture(): void;
  setPaused(paused: boolean): void;
  /** When following, the camera keeps the rover in the middle of the view. */
  setFollowing(following: boolean): void;
  /** Where the rover is, in map space. */
  location(): MapPoint;
  /** Called on every frame with fresh numbers. */
  onTelemetry: ((telemetry: Telemetry) => void) | null;
}

interface ActiveLeg {
  leg: Leg;
  etaMs: number;
  elapsedMs: number;
  onArrival: () => void;
}

/** How much of the leg is done, from 0 to 1. A leg with no duration is done at once. */
function legProgress(active: ActiveLeg): number {
  return active.etaMs > 0 ? Math.min(active.elapsedMs / active.etaMs, 1) : 1;
}

const SLAB_THICKNESS = 14;
// Steep and from the south, so north is up and the labels on the map read normally.
const CAMERA_OFFSET = new Vector3(0, 250, 150);
const SUN_OFFSET = new Vector3(-120, 220, -90);
/** How quickly the camera catches up with the rover. Higher is tighter. */
const FOLLOW_RATE = 4;
/** A frame never advances the mission by more than this, even after the tab was in the background. */
const MAX_FRAME_SECONDS = 0.1;

function createStars(): Points {
  const positions: number[] = [];
  const direction = new Vector3();
  for (let star = 0; star < 1800; star++) {
    direction.randomDirection().multiplyScalar(2600 + Math.random() * 900);
    positions.push(direction.x, direction.y, direction.z);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  const material = new PointsMaterial({
    color: 0xffffff,
    size: 1.6,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.75,
  });
  return new Points(geometry, material);
}

/** The traverse map as a slab, like a model on a mission control table. */
function createTerrain(renderer: WebGLRenderer, scene: Scene): void {
  const cropped = MAP_IMAGE.titleBand / MAP_IMAGE.height;
  const depth = MAP_SIZE.depth * (1 - cropped);
  const centerX = MAP_SIZE.width / 2;
  const centerZ = MAP_SIZE.depth * cropped + depth / 2;

  const texture = new TextureLoader().load(MAP_IMAGE.url);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  texture.repeat.set(1, 1 - cropped);

  const surface = new Mesh(
    new PlaneGeometry(MAP_SIZE.width, depth),
    new MeshStandardMaterial({ map: texture, roughness: 1, metalness: 0 }),
  );
  surface.rotation.x = -Math.PI / 2;
  surface.position.set(centerX, 0, centerZ);
  surface.receiveShadow = true;
  scene.add(surface);

  const slabGeometry = new BoxGeometry(MAP_SIZE.width + 10, SLAB_THICKNESS, depth + 10);
  const slab = new Mesh(slabGeometry, new MeshStandardMaterial({ color: 0x24120c, roughness: 0.9 }));
  slab.position.set(centerX, -SLAB_THICKNESS / 2 - 0.05, centerZ);
  scene.add(slab);

  const rim = new LineSegments(
    new EdgesGeometry(slabGeometry),
    new LineBasicMaterial({ color: 0xff8a4c, transparent: true, opacity: 0.4 }),
  );
  rim.position.copy(slab.position);
  scene.add(rim);
}

export function createWorld(container: HTMLElement): World {
  const renderer = new WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  container.append(renderer.domElement);

  const scene = new Scene();
  scene.background = new Color(0x05060a);
  scene.add(createStars());
  createTerrain(renderer, scene);

  scene.add(new HemisphereLight(0xffe2c4, 0x2a1a14, 1.4));
  const sun = new DirectionalLight(0xfff1dc, 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -45;
  sun.shadow.camera.right = sun.shadow.camera.top = 45;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 700;
  scene.add(sun, sun.target);

  const start = toWorld(MISSION_START);

  // The landing site, marked like the red circle of the original map.
  const landingSite = new Mesh(
    new RingGeometry(9, 10.2, 64),
    new MeshBasicMaterial({ color: 0xff6060, side: DoubleSide }),
  );
  landingSite.rotation.x = -Math.PI / 2;
  landingSite.position.copy(start).setY(0.25);
  scene.add(landingSite);

  // A straight green line from the landing site to the rover: the distance on the display.
  const tetherGeometry = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const tether = new Mesh(
    tetherGeometry,
    new MeshBasicMaterial({ color: 0x30d030, transparent: true, opacity: 0.6, depthWrite: false }),
  );
  scene.add(tether);

  const legMaterials: LegMaterials = {
    planned: new LineMaterial({
      color: 0xfff0f0,
      linewidth: 2,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
    travelled: new LineMaterial({ color: 0xffb066, linewidth: 3.5 }),
  };

  const rover = createRover();
  rover.place(start, 0);
  scene.add(rover.object);

  const camera = new PerspectiveCamera(45, 1, 2, 8000);
  camera.position.copy(start).add(CAMERA_OFFSET);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(start);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 30;
  controls.maxDistance = 1500;
  controls.maxPolarAngle = Math.PI * 0.47;

  const legs: Leg[] = [];
  let active: ActiveLeg | null = null;
  let paused = false;
  let following = true;

  function resize(): void {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width === 0 || height === 0) return;

    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    legMaterials.planned.resolution.set(width, height);
    legMaterials.travelled.resolution.set(width, height);
  }
  new ResizeObserver(resize).observe(container);
  resize();

  const position = start.clone();
  const cameraStep = new Vector3();

  function advanceLeg(deltaSeconds: number): void {
    if (!active || paused) return;

    active.elapsedMs += deltaSeconds * 1000;
    const progress = legProgress(active);
    const heading = active.leg.sample(progress, position);
    rover.driveTo(position, heading, deltaSeconds);
    active.leg.showProgress(progress);

    if (progress >= 1) {
      const { onArrival } = active;
      active = null;
      onArrival();
    }
  }

  function updateTether(): void {
    const reach = rover.object.position.distanceTo(start);
    tether.visible = reach > 0.01;
    tether.position.lerpVectors(start, rover.object.position, 0.5).setY(0.2);
    tether.scale.set(0.8, 1, Math.max(reach, 0.01));
    tether.rotation.y = Math.atan2(rover.object.position.x - start.x, rover.object.position.z - start.z);
  }

  function followRover(deltaSeconds: number): void {
    if (following) {
      cameraStep
        .subVectors(rover.object.position, controls.target)
        .multiplyScalar(1 - Math.exp(-FOLLOW_RATE * deltaSeconds));
      controls.target.add(cameraStep);
      camera.position.add(cameraStep);
    }
    controls.update();

    // The shadow camera is small and travels with the rover, so the shadow stays sharp.
    sun.target.position.copy(rover.object.position);
    sun.position.copy(rover.object.position).add(SUN_OFFSET);
  }

  let lastFrame = performance.now();

  renderer.setAnimationLoop((now) => {
    const deltaSeconds = Math.min((now - lastFrame) / 1000, MAX_FRAME_SECONDS);
    lastFrame = now;

    advanceLeg(deltaSeconds);
    rover.animate(deltaSeconds);
    updateTether();
    followRover(deltaSeconds);
    renderer.render(scene, camera);

    const here = toMap(rover.object.position);
    world.onTelemetry?.({
      offset: { x: here.x - MISSION_START.x, y: here.y - MISSION_START.y },
      legLength: active?.leg.length ?? 0,
      legTravelled: active ? active.leg.length * legProgress(active) : 0,
      distanceFromStart: rover.object.position.distanceTo(start),
    });
  });

  const world: World = {
    onTelemetry: null,

    reset() {
      for (const leg of legs) leg.dispose();
      legs.length = 0;
      active = null;
      position.copy(start);
      rover.place(start, 0);
    },

    drive(waypoints, etaMs, onArrival) {
      const leg = createLeg(waypoints, legMaterials);
      legs.push(leg);
      scene.add(leg.object);
      active = { leg, etaMs, elapsedMs: 0, onArrival };
    },

    takePicture() {
      rover.flash();
    },

    setPaused(nextPaused) {
      paused = nextPaused;
    },

    setFollowing(nextFollowing) {
      following = nextFollowing;
      controls.enablePan = !nextFollowing;
    },

    location() {
      return toMap(rover.object.position);
    },
  };

  return world;
}
