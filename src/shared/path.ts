import type { MapPoint } from './protocol.ts';

/**
 * Turns the SVG-like path strings stored in the mission program into the list
 * of points the rover drives through.
 *
 * The program was written for Raphael.js, whose parser was forgiving: it split
 * "0.72-0.96" into two numbers and silently dropped a segment that did not have
 * enough of them ("l-1.2"). The stored routes rely on both, so this parser
 * reproduces that behaviour instead of following the strict SVG grammar.
 */

// Every SVG command letter is listed so an exponent such as "7e3" is never read as a command.
const COMMAND = /([achlmqrstvz])([^achlmqrstvz]*)/gi;
const NUMBER = /-?\d*\.?\d+(?:e[-+]?\d+)?/gi;

/** How many numbers each supported command consumes per segment. */
const ARITY = { m: 2, l: 2, h: 1, v: 1, z: 0 } as const;

type SupportedCommand = keyof typeof ARITY;

function isSupported(name: string): name is SupportedCommand {
  return name in ARITY;
}

function nextPoint(
  name: Exclude<SupportedCommand, 'z'>,
  relative: boolean,
  from: MapPoint,
  first: number,
  second: number,
): MapPoint {
  const origin = relative ? from : { x: 0, y: 0 };
  if (name === 'h') return { x: origin.x + first, y: from.y };
  if (name === 'v') return { x: from.x, y: origin.y + first };
  return { x: origin.x + first, y: origin.y + second };
}

/** Parses a path into absolute points. Lowercase commands are relative to the previous point. */
export function toWaypoints(path: string): MapPoint[] {
  const points: MapPoint[] = [];
  let current: MapPoint = { x: 0, y: 0 };
  let subpathStart = current;

  for (const [, letter = '', rawValues = ''] of path.matchAll(COMMAND)) {
    const name = letter.toLowerCase();
    if (!isSupported(name)) {
      throw new Error(`Unsupported path command "${letter}": the rover only drives straight legs`);
    }

    if (name === 'z') {
      current = subpathStart;
      points.push(current);
      continue;
    }

    const relative = letter === name;
    const values = (rawValues.match(NUMBER) ?? []).map(Number);
    const arity = ARITY[name];

    // An incomplete trailing group is ignored, exactly like Raphael did.
    for (let index = 0; index + arity <= values.length; index += arity) {
      current = nextPoint(name, relative, current, values[index] ?? 0, values[index + 1] ?? 0);
      if (name === 'm' && index === 0) subpathStart = current;
      points.push(current);
    }
  }

  return points;
}

/** The route for a stored path, driven from the location the rover just reported. */
export function routeFrom(start: MapPoint, path: string): MapPoint[] {
  return toWaypoints(`M${start.x},${start.y}${path}`);
}
