/**
 * Deduces the relief of the terrain from the map image. A photo has no heights, so this is a
 * reading of it: brighter ground is higher, and ground enclosed by a sharp wall is a crater.
 * No three.js and no DOM in here, so it can be tested with painted pixels.
 */

/** RGBA pixels, row by row from the north-west corner. An `ImageData` fits. */
export interface PixelImage {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

/** The rectangle of the world the image covers. */
export interface MapArea {
  originX: number;
  originZ: number;
  width: number;
  depth: number;
}

export interface GridSize {
  columns: number;
  rows: number;
}

/** Heights on a regular grid that covers the area from edge to edge, row by row from the north. */
export interface HeightField extends MapArea, GridSize {
  heights: Float32Array;
}

/** The height of the surface at a world position. */
export type HeightAt = (x: number, z: number) => number;

/** Printed text and lines are white, grey or black; the ground is always clearly orange. */
const MIN_GROUND_SATURATION = 0.3;
/** Pixels next to a label are blended with it, so they are ignored too. */
const LABEL_HALO = 2;

/** Blur radii in pixels, and how many map units a full step from black to white is worth. */
const BROAD_RADIUS = 9;
const BROAD_HEIGHT = 44;
const FINE_RADIUS = 1;
const FINE_HEIGHT = 15;
/** Three box blurs in a row are very close to a Gaussian blur. */
const BLUR_PASSES = 3;
/** Below this share of valid pixels a blurred value means nothing. */
const MIN_WEIGHT = 1e-3;

/** A luminance step this big between neighbors is a crater wall, lit or in shadow. */
const WALL_CONTRAST = 0.2;
const WALL_REACH = 2;
/** Smaller enclosed spots are noise in the photo. */
const MIN_CRATER_PIXELS = 40;
/** Depth and rim height, as shares of the crater radius. Real craters are 3 to 4 times flatter. */
const CRATER_DEPTH = 0.6;
const CRATER_RIM = 0.17;
/** The crest of the rim is on the wall, just outside the enclosed ground. In pixels. */
const RIM_OFFSET = 3;
/** The outer slope of the rim fades within this share of the radius. */
const RIM_FADE = 0.35;
const RIM_REACH = 4;

interface Ground {
  luminance: Float32Array;
  /** 1 where the pixel shows ground, 0 where something is printed on it. */
  valid: Float32Array;
}

interface Pixel {
  x: number;
  y: number;
}

/** Ground that walls separate from the rest. */
interface Patch {
  /** Indexes of its pixels. */
  pixels: number[];
  /** False when it reaches the edge of the map. */
  enclosed: boolean;
}

interface Crater {
  /** Indexes of the enclosed pixels. */
  pixels: number[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** How strong a color is, from 0 for white, grey and black to 1 for a pure color. */
function saturationOf(red: number, green: number, blue: number): number {
  const brightest = Math.max(red, green, blue);
  return brightest > 0 ? (brightest - Math.min(red, green, blue)) / brightest : 0;
}

/** Marks a printed pixel as not being ground, along with the ones around it. */
function maskLabel(valid: Float32Array, width: number, height: number, x: number, y: number): void {
  const left = Math.max(0, x - LABEL_HALO);
  const right = Math.min(width, x + LABEL_HALO + 1);
  for (let row = Math.max(0, y - LABEL_HALO); row <= Math.min(height - 1, y + LABEL_HALO); row++) {
    valid.fill(0, row * width + left, row * width + right);
  }
}

/** Reads how bright every pixel is, and which ones show ground. */
function readGround({ width, height, data }: PixelImage): Ground {
  const luminance = new Float32Array(width * height);
  const valid = new Float32Array(width * height).fill(1);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pixel = y * width + x;
      const red = (data[pixel * 4] ?? 0) / 255;
      const green = (data[pixel * 4 + 1] ?? 0) / 255;
      const blue = (data[pixel * 4 + 2] ?? 0) / 255;
      // The share of each color in how bright the eye sees it (Rec. 709).
      luminance[pixel] = 0.2126 * red + 0.7152 * green + 0.0722 * blue;

      const isPrinted = saturationOf(red, green, blue) < MIN_GROUND_SATURATION;
      if (isPrinted) maskLabel(valid, width, height, x, y);
    }
  }
  return { luminance, valid };
}

/** One box blur along rows (`step` 1) or columns (`step` = row length). Edges are repeated. */
function boxBlur(
  source: Float32Array,
  lines: number,
  lineStep: number,
  length: number,
  step: number,
  radius: number,
): Float32Array {
  const result = new Float32Array(source.length);
  const size = radius * 2 + 1;
  for (let line = 0; line < lines; line++) {
    const start = line * lineStep;
    const at = (index: number): number =>
      source[start + clamp(index, 0, length - 1) * step] ?? 0;

    let sum = 0;
    for (let index = -radius; index <= radius; index++) sum += at(index);
    for (let index = 0; index < length; index++) {
      result[start + index * step] = sum / size;
      sum += at(index + radius + 1) - at(index - radius);
    }
  }
  return result;
}

function blur(source: Float32Array, width: number, radius: number): Float32Array {
  const height = source.length / width;
  let result = source;
  for (let pass = 0; pass < BLUR_PASSES; pass++) {
    result = boxBlur(result, height, width, width, 1, radius);
    result = boxBlur(result, width, 1, height, width, radius);
  }
  return result;
}

/** Blurs the ground only. Where there is none within reach, the value comes from `fallback`. */
function blurGround(
  ground: Ground,
  width: number,
  radius: number,
  fallback: (pixel: number) => number,
): Float32Array {
  const weighted = blur(
    ground.luminance.map((value, pixel) => value * (ground.valid[pixel] ?? 0)),
    width,
    radius,
  );
  const weight = blur(ground.valid, width, radius);
  return weighted.map((value, pixel) => {
    const share = weight[pixel] ?? 0;
    return share > MIN_WEIGHT ? value / share : fallback(pixel);
  });
}

function meanGround({ luminance, valid }: Ground): number {
  let sum = 0;
  let count = 0;
  for (let pixel = 0; pixel < luminance.length; pixel++) {
    if (!valid[pixel]) continue;
    sum += luminance[pixel] ?? 0;
    count++;
  }
  return count > 0 ? sum / count : 0;
}

/** The biggest difference in luminance within a few pixels of this one. */
function contrastAt(
  luminance: Float32Array,
  width: number,
  height: number,
  x: number,
  y: number,
): number {
  let low = Infinity;
  let high = -Infinity;
  for (let row = Math.max(0, y - WALL_REACH); row <= Math.min(height - 1, y + WALL_REACH); row++) {
    for (let col = Math.max(0, x - WALL_REACH); col <= Math.min(width - 1, x + WALL_REACH); col++) {
      const value = luminance[row * width + col] ?? 0;
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
  }
  return high - low;
}

/** Marks the pixels where the luminance changes sharply within a few pixels. */
function findWalls(luminance: Float32Array, width: number): Uint8Array {
  const height = luminance.length / width;
  const walls = new Uint8Array(luminance.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (contrastAt(luminance, width, height, x, y) > WALL_CONTRAST) walls[y * width + x] = 1;
    }
  }
  return walls;
}

/** Collects the patch of ground around `seed`, and marks its pixels as visited. */
function floodFill(seed: number, visited: Uint8Array, width: number): Patch {
  const height = visited.length / width;
  const pixels = [seed];
  let enclosed = true;
  visited[seed] = 1;

  // The list grows while it is read: a flood fill without recursion.
  for (const pixel of pixels) {
    const x = pixel % width;
    const y = (pixel - x) / width;
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1) enclosed = false;
    const neighbors = [
      x > 0 ? pixel - 1 : pixel,
      x < width - 1 ? pixel + 1 : pixel,
      y > 0 ? pixel - width : pixel,
      y < height - 1 ? pixel + width : pixel,
    ];
    for (const neighbor of neighbors) {
      if (visited[neighbor]) continue;
      visited[neighbor] = 1;
      pixels.push(neighbor);
    }
  }
  return { pixels, enclosed };
}

/** Every patch of ground that walls cut off from the edge of the map. */
function findCraters(luminance: Float32Array, width: number): Crater[] {
  // The walls count as visited, so no patch goes through them.
  const visited = findWalls(luminance, width);
  const craters: Crater[] = [];

  for (let seed = 0; seed < visited.length; seed++) {
    if (visited[seed]) continue;
    const { pixels, enclosed } = floodFill(seed, visited, width);
    if (enclosed && pixels.length >= MIN_CRATER_PIXELS) craters.push({ pixels });
  }
  return craters;
}

/** From a pixel to the nearest one of the outline. */
function distanceTo(outline: readonly Pixel[], x: number, y: number): number {
  let distance = Infinity;
  for (const point of outline) {
    distance = Math.min(distance, Math.hypot(point.x - x, point.y - y));
  }
  return distance;
}

/** Digs a bowl into the enclosed ground and raises a rim around it, following its outline. */
function digCrater(heights: Float32Array, width: number, { pixels }: Crater): void {
  const height = heights.length / width;
  const radius = Math.sqrt(pixels.length / Math.PI) + RIM_OFFSET;
  const inside = new Set(pixels);
  const outline: Pixel[] = pixels
    .filter((pixel) => [1, -1, width, -width].some((step) => !inside.has(pixel + step)))
    .map((pixel) => ({ x: pixel % width, y: Math.floor(pixel / width) }));

  const reach = Math.ceil(RIM_OFFSET + radius * RIM_FADE * RIM_REACH);
  const xs = outline.map((point) => point.x);
  const ys = outline.map((point) => point.y);
  const right = Math.min(width - 1, Math.max(...xs) + reach);
  const bottom = Math.min(height - 1, Math.max(...ys) + reach);

  for (let y = Math.max(0, Math.min(...ys) - reach); y <= bottom; y++) {
    for (let x = Math.max(0, Math.min(...xs) - reach); x <= right; x++) {
      const pixel = y * width + x;
      const distance = distanceTo(outline, x, y);
      // Distance from the crest of the rim: positive towards the middle of the crater.
      const inward = RIM_OFFSET + (inside.has(pixel) ? distance : -distance);
      const rim = Math.exp(-((inward / (radius * RIM_FADE)) ** 2)) * CRATER_RIM * radius;
      const fromMiddle = 1 - clamp(inward / radius, 0, 1);
      heights[pixel] = (heights[pixel] ?? 0) + rim - (1 - fromMiddle ** 2) * CRATER_DEPTH * radius;
    }
  }
}

/** Reads a grid of values that covers its area from edge to edge, clamped at the edges. */
function interpolate(values: Float32Array, size: GridSize, column: number, row: number): number {
  const x = clamp(column, 0, size.columns - 1);
  const y = clamp(row, 0, size.rows - 1);
  const left = Math.floor(x);
  const top = Math.floor(y);
  const right = Math.min(left + 1, size.columns - 1);
  const bottom = Math.min(top + 1, size.rows - 1);
  const value = (atColumn: number, atRow: number): number =>
    values[atRow * size.columns + atColumn] ?? 0;

  const north = value(left, top) + (value(right, top) - value(left, top)) * (x - left);
  const south = value(left, bottom) + (value(right, bottom) - value(left, bottom)) * (x - left);
  return north + (south - north) * (y - top);
}

/** Brings a value for each pixel to a grid that covers the image from edge to edge. */
function resample(values: Float32Array, { width, height }: PixelImage, grid: GridSize): Float32Array {
  const source: GridSize = { columns: width, rows: height };
  const result = new Float32Array(grid.columns * grid.rows);
  for (let row = 0; row < grid.rows; row++) {
    for (let column = 0; column < grid.columns; column++) {
      // Grid points sit on the edges of the area, pixels are sampled at their centers.
      const x = (column / (grid.columns - 1)) * width - 0.5;
      const y = (row / (grid.rows - 1)) * height - 0.5;
      result[row * grid.columns + column] = interpolate(values, source, x, y);
    }
  }
  return result;
}

/** The relief of `area`, deduced from the image that covers exactly that area. */
export function createHeightField(image: PixelImage, area: MapArea, grid: GridSize): HeightField {
  const { width } = image;
  const ground = readGround(image);
  const mean = meanGround(ground);
  const broad = blurGround(ground, width, BROAD_RADIUS, () => mean);
  const fine = blurGround(ground, width, FINE_RADIUS, (pixel) => broad[pixel] ?? mean);

  // Hills come from the broad blur, and small bumps from what the fine one adds to it.
  const relief = broad.map(
    (value, pixel) => (value - mean) * BROAD_HEIGHT + ((fine[pixel] ?? value) - value) * FINE_HEIGHT,
  );

  // The edges of a label would look like walls, so it is painted over first.
  const unlabelled = ground.luminance.map((value, pixel) =>
    ground.valid[pixel] ? value : (broad[pixel] ?? mean),
  );
  for (const crater of findCraters(unlabelled, width)) digCrater(relief, width, crater);

  return { ...area, ...grid, heights: resample(relief, image, grid) };
}

/** The height of the surface at a world position. Outside the map, that of the nearest edge. */
export function heightAt(field: HeightField, x: number, z: number): number {
  const column = ((x - field.originX) / field.width) * (field.columns - 1);
  const row = ((z - field.originZ) / field.depth) * (field.rows - 1);
  return interpolate(field.heights, field, column, row);
}
