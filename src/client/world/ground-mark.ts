import {
  CustomBlending,
  DoubleSide,
  MeshBasicMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  SrcAlphaFactor,
  type ColorRepresentation,
} from 'three';

/**
 * When a layer is drawn. three.js draws the solid things from the lowest order up, and whatever
 * asks for no order, like the rover and its route, at 0.
 */
export const DRAW_ORDER = { TERRAIN: -2, GROUND_MARK: -1 } as const;

/**
 * Paint for a mark on the ground: the terrain shows through it, and the rover, the lander and the
 * route are drawn over it.
 *
 * It blends without being marked as transparent, because three.js draws transparent things after
 * every solid one, which would put the mark over the rover. It writes no depth either, so nothing
 * drawn later can end up hidden behind it.
 */
export function createGroundMarkMaterial(
  color: ColorRepresentation,
  opacity: number,
): MeshBasicMaterial {
  return new MeshBasicMaterial({
    color,
    opacity,
    transparent: false,
    blending: CustomBlending,
    blendSrc: SrcAlphaFactor,
    blendDst: OneMinusSrcAlphaFactor,
    // The same alpha as an ordinary transparent material, so the canvas stays as solid as it was.
    blendSrcAlpha: OneFactor,
    depthWrite: false,
    side: DoubleSide,
  });
}
