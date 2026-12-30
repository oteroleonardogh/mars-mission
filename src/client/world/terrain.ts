import {
  Box3,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  ImageLoader,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  Vector3,
  type BufferAttribute,
  type WebGLRenderer,
} from 'three';

import { DRAW_ORDER } from './ground-mark.ts';
import { MAP_IMAGE, MAP_SIZE } from './map.ts';
import {
  createHeightField,
  heightAt,
  type GridSize,
  type HeightAt,
  type HeightField,
  type MapArea,
  type PixelImage,
} from './relief.ts';

/** One vertex every 2 map units: about 113,000 in total. */
const GRID: GridSize = { columns: 308, rows: 368 };
/** How far the block goes below the lowest point of its edges. */
const SLAB_THICKNESS = 16;
/** One pixel of the map is 11 m wide, so close up the ground gets a made-up grain of sand and stones. */
const GRAIN = { pixels: 256, tileUnits: 14, stones: 90, stoneRadius: 3, bump: 2.5 } as const;
const WALL_TOP = new Color(0xb0683a);
const WALL_BOTTOM = new Color(0x4a2616);

const TITLE_SHARE = MAP_IMAGE.titleBand / MAP_IMAGE.height;
/** The part of the world covered by the image once its title band is cropped away. */
const AREA: MapArea = {
  originX: 0,
  originZ: MAP_SIZE.depth * TITLE_SHARE,
  width: MAP_SIZE.width,
  depth: MAP_SIZE.depth * (1 - TITLE_SHARE),
};

export interface Terrain {
  readonly object: Group;
  /** Encloses the whole block. */
  readonly bounds: Box3;
  readonly heightAt: HeightAt;
}

/** The pixels below the title band: the same region the texture shows. */
function readPixels(image: HTMLImageElement): PixelImage {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight - MAP_IMAGE.titleBand;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot read the pixels of the map');
  context.drawImage(image, 0, -MAP_IMAGE.titleBand);
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

/** A tile of random bumps. From far away it averages out and disappears. */
function createGrain(): CanvasTexture {
  const size = GRAIN.pixels;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (context) {
    const gray = (level: number): string => `rgb(${level} ${level} ${level})`;
    for (let y = 0; y < size; y += 2) {
      for (let x = 0; x < size; x += 2) {
        context.fillStyle = gray(Math.round(90 + Math.random() * 30));
        context.fillRect(x, y, 2, 2);
      }
    }
    context.fillStyle = gray(220);
    for (let stone = 0; stone < GRAIN.stones; stone++) {
      const radius = 0.5 + Math.random() ** 3 * GRAIN.stoneRadius;
      // Kept away from the edges of the tile, so no stone is cut in half.
      const place = (): number => radius + Math.random() * (size - 2 * radius);
      context.beginPath();
      context.arc(place(), place(), radius, 0, Math.PI * 2);
      context.fill();
    }
  }

  const grain = new CanvasTexture(canvas);
  grain.wrapS = grain.wrapT = RepeatWrapping;
  grain.repeat.set(AREA.width / GRAIN.tileUnits, AREA.depth / GRAIN.tileUnits);
  return grain;
}

function createSurface(field: HeightField, image: HTMLImageElement, renderer: WebGLRenderer): Mesh {
  const texture = new Texture(image);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  texture.repeat.set(1, 1 - TITLE_SHARE);
  texture.needsUpdate = true;

  const geometry = new PlaneGeometry(field.width, field.depth, field.columns - 1, field.rows - 1);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(field.originX + field.width / 2, 0, field.originZ + field.depth / 2);
  // The plane lists its vertices row by row from the north-west, like the height field.
  const positions = geometry.getAttribute('position') as BufferAttribute;
  field.heights.forEach((height, vertex) => positions.setY(vertex, height));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const material = new MeshStandardMaterial({
    map: texture,
    bumpMap: createGrain(),
    bumpScale: GRAIN.bump,
    roughness: 1,
    metalness: 0,
    // Pushed back a little, so the lines drawn on the ground never flicker through it.
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const surface = new Mesh(geometry, material);
  surface.receiveShadow = true;
  surface.castShadow = true;
  surface.renderOrder = DRAW_ORDER.TERRAIN;
  return surface;
}

/** The edge of the surface, clockwise seen from above. */
function traceEdge(field: HeightField): Vector3[] {
  const lastColumn = field.columns - 1;
  const lastRow = field.rows - 1;
  const point = (column: number, row: number): Vector3 =>
    new Vector3(
      field.originX + (column / lastColumn) * field.width,
      field.heights[row * field.columns + column] ?? 0,
      field.originZ + (row / lastRow) * field.depth,
    );

  const edge: Vector3[] = [];
  for (let column = 0; column < lastColumn; column++) edge.push(point(column, 0));
  for (let row = 0; row < lastRow; row++) edge.push(point(lastColumn, row));
  for (let column = lastColumn; column > 0; column--) edge.push(point(column, lastRow));
  for (let row = lastRow; row > 0; row--) edge.push(point(0, row));
  return edge;
}

/** The cut sides of the block, from the edge of the surface down to a flat base. */
function createSides(edge: Vector3[], base: number): Group {
  const positions: number[] = [];
  const colors: number[] = [];
  edge.forEach((from, index) => {
    const to = edge[(index + 1) % edge.length] ?? from;
    positions.push(from.x, from.y, from.z, to.x, to.y, to.z, to.x, base, to.z);
    positions.push(from.x, from.y, from.z, to.x, base, to.z, from.x, base, from.z);
    for (const color of [WALL_TOP, WALL_TOP, WALL_BOTTOM, WALL_TOP, WALL_BOTTOM, WALL_BOTTOM]) {
      colors.push(color.r, color.g, color.b);
    }
  });

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const walls = new Mesh(
    geometry,
    new MeshStandardMaterial({ vertexColors: true, roughness: 1, side: DoubleSide }),
  );
  walls.renderOrder = DRAW_ORDER.TERRAIN;

  const outline = new LineLoop(
    new BufferGeometry().setFromPoints(edge),
    new LineBasicMaterial({ color: 0xff8a4c, transparent: true, opacity: 0.45 }),
  );
  return new Group().add(walls, outline);
}

/** The traverse map as a solid block, like a model on a mission control table. */
export async function createTerrain(renderer: WebGLRenderer): Promise<Terrain> {
  const image = await new ImageLoader().loadAsync(MAP_IMAGE.url);
  const field = createHeightField(readPixels(image), AREA, GRID);
  const edge = traceEdge(field);
  const base = Math.min(...edge.map((point) => point.y)) - SLAB_THICKNESS;

  const object = new Group().add(createSurface(field, image, renderer), createSides(edge, base));
  return {
    object,
    bounds: new Box3().setFromObject(object),
    heightAt: (x, z) => heightAt(field, x, z),
  };
}
