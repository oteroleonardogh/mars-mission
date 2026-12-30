import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  MathUtils,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Shape,
  SphereGeometry,
  Vector2,
  Vector3,
} from 'three';

import { deckOffset } from './egress.ts';
import {
  AIRBAG_CLUSTER_DIAMETER,
  DECK_HEIGHT,
  FOOTPRINT_RADIUS,
  LOBES_PER_FACE,
  PARACHUTE_DIAMETER,
  PETAL_CORNER_CUT,
  PETAL_EDGE,
  PETAL_INRADIUS,
  RELEASE_ALTITUDE,
} from './lander-size.ts';
import { LANDING_PHASE, type LandingState } from './landing.ts';
import type { HeightAt } from './relief.ts';
import { SCALE } from './rover.ts';

/*
 * The model is built in meters, like the rover, and lives in the frame of the open lander: the
 * origin is on the ground at the landing site and y is up. Shapes with no source in
 * lander-size.ts are approximations from photos.
 */

const SIDE_PETALS = 3;
const PETAL_STEP = (2 * Math.PI) / SIDE_PETALS;
const PLATE = { thickness: 0.06, inset: 0.1, lift: 0.006 } as const;

/** From the middle of the closed tetrahedron to the middle of each face. */
const FACE_DISTANCE = PETAL_EDGE / (2 * Math.sqrt(6));
/** Turns of a side petal around its hinge, from lying in the plane of the base petal. */
const CLOSED_ANGLE = -Math.acos(-1 / 3);
/** The open petals slope down with the ramp the rover drives on, so their tips dig in the soil. */
const OPEN_ANGLE = Math.atan(DECK_HEIGHT / (FOOTPRINT_RADIUS - PETAL_INRADIUS));

const LOBE_RADIUS = 0.85;
/** From the face of the petal to the middle of a full lobe. */
const LOBE_STANDOFF = 0.6;
/** How far the three outer lobes are from the middle of the face, to get the size of the cluster. */
const LOBE_REACH = Math.sqrt(
  (AIRBAG_CLUSTER_DIAMETER / 2 - LOBE_RADIUS) ** 2 - (FACE_DISTANCE + LOBE_STANDOFF) ** 2,
);
/** A flat lobe: pulled in under the petal, with its edge still showing. */
const FLAT_LOBE = { width: 0.36, height: 0.08, standoff: 0.19, reach: 1 } as const;

const APRON = {
  /** Half the angle a sheet covers. It reaches under the petals on both sides. */
  halfAngle: 0.8,
  ribs: 10,
  rings: 6,
  /** Under the plane of the petals, so the two never flicker through each other. */
  drop: 0.015,
  /** The rim goes this far into the ground, which is not perfectly flat. */
  hem: 0.12,
} as const;
/** The fabric is spread by the petals during the last part of their way. */
const APRON_SPREAD_START = 0.6;

/** Staged: the real bridle is 20 m long, and the canopy would be out of the picture. */
const BRIDLE_LENGTH = 3;
const SUSPENSION_LENGTH = 6;
const BACKSHELL = { top: 0.4, bottom: 1.3, height: 1.1 } as const;
const CANOPY = { gores: 24, rings: 6, opening: 1.25, flatness: 0.8 } as const;
/** Where the free parachute goes before it is out of sight, in meters. */
const PARACHUTE_ESCAPE = new Vector3(-26, 10, -8);

/** Where the first touch is, seen from the site, in meters. */
const APPROACH = new Vector3(-15, 0, -5);
/** Whole turns, so the cluster hangs upright under the parachute and stops upright too. */
const ROLL_TURNS = 2;
/** How fast the rolling cluster turns to face the first move. Higher is snappier. */
const AIM_RATE = 4;

const VERTICAL = new Vector3(0, 1, 0);

export interface Lander {
  readonly object: Group;
  /** Where the middle of the base petal is, in world space. The rover stands there. */
  readonly deck: Vector3;
  /** Asks for an egress aid at this heading. Only a lander that is still rolling can turn to it. */
  aim(heading: number): void;
  /** Puts everything where it is at this moment of the landing. */
  show(state: LandingState, deltaSeconds: number): void;
}

/** A petal and its bag. The hinge is the x axis, the petal goes along z, and y is its inner side. */
interface Petal {
  object: Group;
  setInflation(inflation: number): void;
}

/** The outline of a petal, seen from its inner side, with the corners cut off. */
function petalOutline(inset: number): Shape {
  const middle = new Vector2(0, PETAL_INRADIUS);
  const height = PETAL_INRADIUS * 3;
  const corners = [
    new Vector2(-PETAL_EDGE / 2, 0),
    new Vector2(PETAL_EDGE / 2, 0),
    new Vector2(0, height),
  ];
  const cut = PETAL_CORNER_CUT / PETAL_EDGE;
  const points = corners.flatMap((corner, index) => {
    const before = corners[(index + 2) % 3] ?? corner;
    const after = corners[(index + 1) % 3] ?? corner;
    return [corner.clone().lerp(before, cut), corner.clone().lerp(after, cut)];
  });
  return new Shape(points.map((point) => point.lerp(middle, inset)));
}

/** A flat plate whose upper side is at y = 0. */
function plate(outline: Shape, thickness: number): BufferGeometry {
  const geometry = new ExtrudeGeometry(outline, { depth: thickness, bevelEnabled: false });
  // The outline is drawn on x and y: lay it down so its y goes along z.
  return geometry.rotateX(Math.PI / 2);
}

/** Directions of the six lobes from the middle of a face, on x and z: three corners, three sides. */
function lobeSpots(): Vector2[] {
  return Array.from({ length: LOBES_PER_FACE }, (_, lobe) => {
    const angle = (lobe * 2 * Math.PI) / LOBES_PER_FACE;
    // Balls racked in a triangle: the ones on the sides are half as far as the ones in the corners.
    const reach = lobe % 2 === 0 ? 1 : 0.5;
    return new Vector2(Math.sin(angle) * reach, Math.cos(angle) * reach);
  });
}

/** Full or flat, a lobe keeps to its side of the petal. */
function placeLobe(spot: Vector2, inflation: number, position: Vector3, size: Vector3): void {
  const reach = MathUtils.lerp(FLAT_LOBE.reach, LOBE_REACH, inflation);
  const standoff = MathUtils.lerp(FLAT_LOBE.standoff, LOBE_STANDOFF, inflation);
  position.set(spot.x * reach, -standoff, PETAL_INRADIUS + spot.y * reach);
  const width = MathUtils.lerp(FLAT_LOBE.width, LOBE_RADIUS, inflation);
  size.set(width, MathUtils.lerp(FLAT_LOBE.height, LOBE_RADIUS, inflation), width);
}

/** The fabric between the petals: one sheet for each gap, on the surface the rover drives down. */
function createApronGeometry(): BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const cloth = new Color(0xcfc4ab);
  const rib = new Color(0x8f8570);

  for (let gap = 0; gap < SIDE_PETALS; gap++) {
    const middle = (gap + 0.5) * PETAL_STEP;
    const first = positions.length / 3;
    const columns = APRON.ribs * 2;
    for (let column = 0; column <= columns; column++) {
      const angle = middle + APRON.halfAngle * ((2 * column) / columns - 1);
      const color = column % 2 === 0 ? rib : cloth;
      for (let ring = 0; ring <= APRON.rings; ring++) {
        const radius = MathUtils.lerp(PETAL_INRADIUS, FOOTPRINT_RADIUS, ring / APRON.rings);
        const hem = ring === APRON.rings ? APRON.hem : 0;
        const height = deckOffset(radius * SCALE) / SCALE - APRON.drop - hem;
        positions.push(Math.sin(angle) * radius, height, Math.cos(angle) * radius);
        colors.push(color.r, color.g, color.b);
        if (column === columns || ring === APRON.rings) continue;
        const here = first + column * (APRON.rings + 1) + ring;
        const next = here + APRON.rings + 1;
        indices.push(here, here + 1, next, next, here + 1, next + 1);
      }
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** A dome with gores in two colors. The origin is in the middle of its rim. */
function createCanopyGeometry(): BufferGeometry {
  const radius = PARACHUTE_DIAMETER / 2 / Math.sin(CANOPY.opening);
  const dome = new SphereGeometry(
    radius, CANOPY.gores, CANOPY.rings, 0, 2 * Math.PI, 0, CANOPY.opening,
  ).toNonIndexed();
  dome.translate(0, -radius * Math.cos(CANOPY.opening), 0).scale(1, CANOPY.flatness, 1);

  const positions = dome.getAttribute('position');
  const colors: number[] = [];
  const pale = new Color(0xf3ede2);
  const bright = new Color(0xd9622b);
  /** Which gore a triangle is in. Its corners are on the seams, but its middle never is. */
  function goreOf(triangle: number): number {
    let x = 0;
    let z = 0;
    for (let corner = triangle; corner < triangle + 3; corner++) {
      x += positions.getX(corner);
      z += positions.getZ(corner);
    }
    return Math.floor((Math.atan2(z, x) / (2 * Math.PI) + 1) * CANOPY.gores);
  }

  for (let triangle = 0; triangle < positions.count; triangle += 3) {
    const color = goreOf(triangle) % 2 === 0 ? pale : bright;
    for (let corner = 0; corner < 3; corner++) colors.push(color.r, color.g, color.b);
  }
  dome.setAttribute('color', new Float32BufferAttribute(colors, 3));
  dome.computeVertexNormals();
  return dome;
}

/** Canopy, lines, backshell and bridle. The origin is where the bridle holds the lander. */
function createParachute(): { object: Group; setOpacity(opacity: number): void } {
  const object = new Group();
  const cloth = new MeshStandardMaterial({
    vertexColors: true, side: DoubleSide, roughness: 0.9, transparent: true,
  });
  const shell = new MeshStandardMaterial({ color: 0xd8cbb4, roughness: 0.8, transparent: true });
  const cord = new LineBasicMaterial({ color: 0xe9e2d4, transparent: true });

  const shellBottom = BRIDLE_LENGTH;
  const shellTop = shellBottom + BACKSHELL.height;
  const rim = shellTop + SUSPENSION_LENGTH;

  const canopy = new Mesh(createCanopyGeometry(), cloth);
  canopy.position.y = rim;
  const backshell = new Mesh(
    new CylinderGeometry(BACKSHELL.top, BACKSHELL.bottom, BACKSHELL.height, 24),
    shell,
  );
  backshell.position.y = (shellBottom + shellTop) / 2;
  canopy.castShadow = backshell.castShadow = true;

  const cords = [new Vector3(), new Vector3(0, shellBottom, 0)];
  for (let gore = 0; gore < CANOPY.gores; gore += 2) {
    const angle = (gore / CANOPY.gores) * 2 * Math.PI;
    const reach = PARACHUTE_DIAMETER / 2;
    cords.push(
      new Vector3(0, shellTop, 0),
      new Vector3(Math.cos(angle) * reach, rim, Math.sin(angle) * reach),
    );
  }
  object.add(canopy, backshell, new LineSegments(new BufferGeometry().setFromPoints(cords), cord));

  return {
    object,
    setOpacity(opacity) {
      for (const material of [cloth, shell, cord]) material.opacity = opacity;
    },
  };
}

/** Builds the lander once. Every mission shows the same objects again, so nothing piles up. */
export function createLander(site: Vector3, up: Vector3, heightAt: HeightAt): Lander {
  const object = new Group();
  object.position.copy(site);
  object.scale.setScalar(SCALE);

  const frame = new MeshStandardMaterial({ color: 0xb9b3a6, metalness: 0.3, roughness: 0.55 });
  const panel = new MeshStandardMaterial({ color: 0x4a4d57, metalness: 0.2, roughness: 0.7 });
  const bag = new MeshStandardMaterial({ color: 0xd2bd97, roughness: 0.95 });
  const fabric = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.95 });

  const frameGeometry = plate(petalOutline(0), PLATE.thickness);
  const panelGeometry = plate(petalOutline(PLATE.inset), PLATE.lift).translate(0, PLATE.lift, 0);
  const lobeGeometry = new SphereGeometry(1, 24, 16);
  const spots = lobeSpots();

  const lobeMatrix = new Matrix4();
  const lobePosition = new Vector3();
  const lobeSize = new Vector3();
  const upright = new Quaternion();

  function createPetal(): Petal {
    const petal = new Group();
    const lobes = new InstancedMesh(lobeGeometry, bag, spots.length);
    // Its bounds change with every step of the deflation, so it must not be culled by them.
    lobes.frustumCulled = false;
    for (const mesh of [new Mesh(frameGeometry, frame), new Mesh(panelGeometry, panel), lobes]) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      petal.add(mesh);
    }
    return {
      object: petal,
      setInflation(inflation) {
        spots.forEach((spot, index) => {
          placeLobe(spot, inflation, lobePosition, lobeSize);
          lobes.setMatrixAt(index, lobeMatrix.compose(lobePosition, upright, lobeSize));
        });
        lobes.instanceMatrix.needsUpdate = true;
      },
    };
  }

  // The body turns around the middle of the tetrahedron; its base petal is one face below.
  const body = new Group();
  const base = new Group();
  base.position.y = -FACE_DISTANCE;
  object.add(body.add(base));

  const basePetal = createPetal();
  basePetal.object.position.z = PETAL_INRADIUS;
  basePetal.object.rotation.y = Math.PI;
  base.add(basePetal.object);

  const sidePetals = Array.from({ length: SIDE_PETALS }, (_, index) => {
    const side = new Group();
    side.rotation.y = index * PETAL_STEP;
    const petal = createPetal();
    petal.object.position.z = PETAL_INRADIUS;
    base.add(side.add(petal.object));
    return petal;
  });
  const petals = [basePetal, ...sidePetals];

  const apron = new Mesh(createApronGeometry(), fabric);
  apron.castShadow = true;
  apron.receiveShadow = true;
  base.add(apron);
  // The sheets are drawn from the ground up, and the base petal is the deck.
  apron.position.y = -DECK_HEIGHT;

  const parachute = createParachute();
  object.add(parachute.object);

  function swing(share: number): void {
    const angle = MathUtils.lerp(CLOSED_ANGLE, OPEN_ANGLE, share);
    for (const petal of sidePetals) petal.object.rotation.x = angle;
  }

  /** The middles of all the full lobes around the closed lander, from its own middle. */
  function clusterLobes(): Vector3[] {
    swing(0);
    body.updateMatrixWorld(true);
    const toBody = body.matrixWorld.clone().invert();
    return petals.flatMap((petal) =>
      spots.map((spot) => {
        const middle = new Vector3();
        placeLobe(spot, 1, middle, lobeSize);
        return middle.applyMatrix4(petal.object.matrixWorld).applyMatrix4(toBody);
      }),
    );
  }
  const lobes = clusterLobes();
  const turned = new Vector3();

  /** From the middle of the cluster down to its lowest point, the way it is turned now. */
  function support(): number {
    let lowest = 0;
    for (const lobe of lobes) {
      lowest = Math.min(lowest, turned.copy(lobe).applyQuaternion(body.quaternion).y);
    }
    return LOBE_RADIUS - lowest;
  }

  const deck = new Vector3();
  /** Where the lander is sideways, from the site, in meters. */
  const place = new Vector3();
  const tilt = new Quaternion().setFromUnitVectors(VERTICAL, up);
  const rollAxis = new Vector3().crossVectors(APPROACH, VERTICAL).normalize();
  const roll = new Quaternion();
  const turn = new Quaternion();
  let yaw = 0;
  let aimedYaw = 0;

  function openPetals(state: LandingState): void {
    for (const petal of petals) petal.setInflation(state.inflation);
    swing(state.petals);
    const spread = MathUtils.smoothstep(state.petals, APRON_SPREAD_START, 1);
    apron.visible = spread > 0;
    apron.scale.set(spread, 1, spread);
  }

  function turnBody(state: LandingState): void {
    roll.setFromAxisAngle(rollAxis, state.roll * ROLL_TURNS * 2 * Math.PI);
    turn.setFromAxisAngle(VERTICAL, yaw);
    body.quaternion.copy(roll).multiply(tilt).multiply(turn);
  }

  /** Puts the body and the parachute where they are. The body has to be turned already. */
  function placeParts(state: LandingState): void {
    place.copy(APPROACH).multiplyScalar(state.drift);
    const x = site.x + place.x * SCALE;
    const z = site.z + place.z * SCALE;
    const ground = (heightAt(x, z) - site.y) / SCALE;
    const onBags = support();
    const onGround = DECK_HEIGHT + FACE_DISTANCE;
    const height = ground + state.altitude + MathUtils.lerp(onGround, onBags, state.inflation);
    // On a slope the middle of the tetrahedron is not right above the base petal, which has to
    // stay on the site.
    body.position.set(place.x, height - FACE_DISTANCE, place.z).addScaledVector(up, FACE_DISTANCE);
    deck.set(x, site.y + (height - FACE_DISTANCE) * SCALE, z);

    parachute.object.visible = state.parachuteAway < 1;
    parachute.setOpacity(1 - state.parachuteAway);
    parachute.object.position
      .set(place.x, ground + Math.max(state.altitude, RELEASE_ALTITUDE) + onBags * 2, place.z)
      .addScaledVector(PARACHUTE_ESCAPE, state.parachuteAway ** 2);
  }

  return {
    object,
    deck,

    aim(heading) {
      // The gaps between the petals are all alike, so the closest one goes to the heading.
      const off = heading - PETAL_STEP / 2 - yaw;
      aimedYaw = yaw + off - Math.round(off / PETAL_STEP) * PETAL_STEP;
    },

    show(state, deltaSeconds) {
      const rolling = state.phase === LANDING_PHASE.DESCENT || state.phase === LANDING_PHASE.BOUNCE;
      if (rolling) yaw += (aimedYaw - yaw) * (1 - Math.exp(-AIM_RATE * deltaSeconds));

      openPetals(state);
      turnBody(state);
      placeParts(state);
    },
  };
}
