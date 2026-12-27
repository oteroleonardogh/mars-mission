import { MathUtils, OrthographicCamera, Vector3, type Box3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import { frameBox, ISOMETRIC_DIRECTION, type Framing } from './framing.ts';
import { ROVER_SIZE } from './rover.ts';
import { easeZoom, stepZoom, type ZoomDirection } from './zoom.ts';

/** An orthographic view looks the same from any distance: this only has to clear the terrain. */
const CAMERA_DISTANCE = 2000;
const CAMERA_FAR = 5000;
/**
 * Pixels per map unit when Follow starts, and at most: chosen by how wide the rover gets on screen.
 * Follow starts far enough to keep the whole parachute in the picture while the lander comes down.
 */
const FOLLOW_ZOOM = 40 / ROVER_SIZE.width;
const MAX_ZOOM = 260 / ROVER_SIZE.width;
/** How far out of the overview the user can zoom. */
const MIN_ZOOM_SHARE = 0.6;
const TRANSITION_SECONDS = 1.4;
/** The buttons at the bottom of the page. */
const CONTROLS_HEIGHT = 56;

/** The way from one view to the next one. */
interface Transition {
  elapsed: number;
  target: Vector3;
  direction: Vector3;
  zoom: number;
}

export interface View {
  readonly camera: OrthographicCamera;
  /** The point in the middle of the window. */
  readonly target: Vector3;
  /**
   * Fits the view to the new window size. Outside Follow it goes back to the whole map at the
   * isometric angle, so it drops the rotation, pan and zoom the user had.
   */
  resize(width: number, height: number): void;
  /**
   * Zooms in on the subject and stays with it, or goes back to the whole map. Follow comes back
   * at the distance the user left it.
   */
  setFollowing(following: boolean): void;
  /** One step in or out, like the wheel. */
  zoom(direction: ZoomDirection): void;
  /** `subject` is what Follow keeps in the middle: the lander coming down, then the rover. */
  update(subject: Vector3, deltaSeconds: number): void;
}

export function createView(canvas: HTMLCanvasElement, bounds: Box3): View {
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, CAMERA_FAR);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.maxZoom = MAX_ZOOM;

  let overview: Framing = { target: new Vector3(), zoom: 1 };
  let following = false;
  let followZoom = FOLLOW_ZOOM;
  /** Where a step in or out is gliding to. */
  let zoomGoal: number | null = null;
  let transition: Transition | null = null;
  const direction = new Vector3();

  function look(target: Vector3, from: Vector3, zoom: number): void {
    controls.target.copy(target);
    camera.position.copy(target).addScaledVector(from, CAMERA_DISTANCE);
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
  }

  function finishTransition(): void {
    transition = null;
    controls.enabled = true;
  }

  function advanceTransition(active: Transition, subject: Vector3, deltaSeconds: number): void {
    active.elapsed += deltaSeconds;
    const progress = MathUtils.smootherstep(active.elapsed / TRANSITION_SECONDS, 0, 1);
    const goal = following ? subject : overview.target;
    const goalZoom = following ? followZoom : overview.zoom;
    const goalDirection = following ? active.direction : ISOMETRIC_DIRECTION;

    // Zoom is a ratio: moving through its logarithm feels like a constant speed.
    const zoom = Math.exp(MathUtils.lerp(Math.log(active.zoom), Math.log(goalZoom), progress));
    direction.lerpVectors(active.direction, goalDirection, progress).normalize();
    look(controls.target.lerpVectors(active.target, goal, progress), direction, zoom);
    if (progress >= 1) finishTransition();
  }

  function glide(goal: number, deltaSeconds: number): void {
    camera.zoom = easeZoom(camera.zoom, goal, deltaSeconds);
    camera.updateProjectionMatrix();
    if (camera.zoom === goal) zoomGoal = null;
  }

  // The wheel takes over from a step that is still gliding, so the two never pull apart.
  canvas.addEventListener(
    'wheel',
    () => {
      zoomGoal = null;
    },
    { passive: true },
  );

  return {
    camera,
    target: controls.target,

    resize(width, height) {
      camera.left = -width / 2;
      camera.right = width / 2;
      camera.top = height / 2;
      camera.bottom = -height / 2;
      camera.updateProjectionMatrix();

      overview = frameBox(bounds, { width, height, bottomInset: CONTROLS_HEIGHT });
      controls.minZoom = overview.zoom * MIN_ZOOM_SHARE;
      if (following) return;
      finishTransition();
      look(overview.target, ISOMETRIC_DIRECTION, overview.zoom);
    },

    setFollowing(nextFollowing) {
      // The distance the user chose stays theirs: Follow comes back to it, also after a restart.
      if (following && !transition) followZoom = zoomGoal ?? camera.zoom;
      zoomGoal = null;
      following = nextFollowing;
      controls.enablePan = !following;
      // The user cannot steer during the short flight, so the two never fight over the camera.
      controls.enabled = false;
      transition = {
        elapsed: 0,
        target: controls.target.clone(),
        direction: camera.position.clone().sub(controls.target).normalize(),
        zoom: camera.zoom,
      };
    },

    zoom(direction) {
      const limits = { min: controls.minZoom, max: controls.maxZoom };
      if (!transition) {
        zoomGoal = stepZoom(zoomGoal ?? camera.zoom, direction, limits);
      } else if (following) {
        // On the flight into Follow, a step moves where the flight ends.
        followZoom = stepZoom(followZoom, direction, limits);
      }
    },

    update(subject, deltaSeconds) {
      if (transition) {
        advanceTransition(transition, subject, deltaSeconds);
      } else {
        if (zoomGoal !== null) glide(zoomGoal, deltaSeconds);
        if (following) {
          camera.position.add(subject).sub(controls.target);
          controls.target.copy(subject);
        }
      }
      controls.update(deltaSeconds);
    },
  };
}
