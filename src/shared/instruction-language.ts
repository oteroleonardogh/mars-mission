/**
 * The language Mission Control uses to tell the rover what to do.
 *
 * It is a DSL, a small language made for one job. Read this file from top to bottom to learn it.
 *
 * A PROGRAM is a list of numbered lines, stored in MongoDB with one document per line:
 *
 *     { program: 1, line: 1, type: 'move', path: 'l0.72-0.96l-1.2-0.72', ETA: 7000 }
 *     { program: 1, line: 2, type: 'take_picture' }
 *     { program: 1, line: 3, type: 'end_of_mission' }
 *
 * A LINE is one instruction. Lines run in order, one at a time: Mission Control sends the next
 * one only when the rover reports back from the one before.
 *
 * Each line goes through the same steps:
 *
 *     StoredInstruction  --toRoverInstruction-->  RoverInstruction  --Socket.IO-->  the rover
 *
 * Two things can go wrong, and they end differently:
 *
 * - A MALFORMED line has a word that is not in the language, or misses a part it needs. The
 *   program stops there: moves build on each other, so skipping one could send the rover anywhere.
 * - An instruction that is well formed but NOT IMPLEMENTED by the rover does no harm. The rover
 *   says so in its log and reports back, and the program goes on.
 */
import { routeFrom } from './path.ts';

// ---------------------------------------------------------------------------------------------
// The words
// ---------------------------------------------------------------------------------------------

export const INSTRUCTION_TYPE = {
  /** Drive along a path. The only instruction that carries data. */
  MOVE: 'move',
  /** Take a picture from here, and send it with the next report. */
  TAKE_PICTURE: 'take_picture',
  /** Examine the ground. Part of the language, but this rover does not implement it. */
  TERRAIN_TEST: 'terrain_test',
  /** Nothing else to do: the last line of a program. */
  END_OF_MISSION: 'end_of_mission',
} as const;

export type InstructionType = (typeof INSTRUCTION_TYPE)[keyof typeof INSTRUCTION_TYPE];

// ---------------------------------------------------------------------------------------------
// A line as it is stored
// ---------------------------------------------------------------------------------------------

/**
 * One line of a program, as it is stored.
 * The field names match the documents the original app wrote to MongoDB, so a
 * database seeded years ago is still readable.
 */
export interface StoredInstruction {
  program: number;
  /** Position of the line in its program, starting at 1. */
  line: number;
  type: InstructionType;
  /**
   * The route to drive, only for `move`. It is written like an SVG path: `l3,4` goes 3 to the east
   * and 4 to the south of the previous point, `L3,4` goes to that point of the map. See path.ts.
   */
  path?: string;
  /** Milliseconds the move should take. Only for `move`. */
  ETA?: number;
}

/** What a program file contains: the instructions without their position. */
export type ProgramStep = Omit<StoredInstruction, 'program' | 'line'>;

// ---------------------------------------------------------------------------------------------
// The same line as it is sent to the rover
// ---------------------------------------------------------------------------------------------

/** A point in map space: the coordinate system the stored paths were drawn in. */
export interface MapPoint {
  x: number;
  y: number;
}

export interface MoveInstruction {
  type: typeof INSTRUCTION_TYPE.MOVE;
  /** Position of the instruction in the program, starting at 1. */
  line: number;
  /** Points to drive through, in order. The first one is the rover's reported location. */
  waypoints: MapPoint[];
  /** The ETA of the line. The rover may take longer: it never breaks its own speed limit. */
  etaMs: number;
}

export interface ActionInstruction {
  type: Exclude<InstructionType, typeof INSTRUCTION_TYPE.MOVE>;
  line: number;
}

export type RoverInstruction = MoveInstruction | ActionInstruction;

/**
 * Translates a stored line for a rover that is at `location`. The path of a `move` becomes a list
 * of points, so the rover needs to know nothing about SVG.
 */
export function toRoverInstruction(
  stored: StoredInstruction,
  location: MapPoint,
): RoverInstruction {
  if (stored.type !== INSTRUCTION_TYPE.MOVE) return { type: stored.type, line: stored.line };

  return {
    type: stored.type,
    line: stored.line,
    waypoints: routeFrom(location, stored.path ?? ''),
    etaMs: stored.ETA ?? 0,
  };
}

// ---------------------------------------------------------------------------------------------
// The rules of a well-formed line
//
// A type only promises what the compiler can see. These guards check what comes from outside:
// a program file, the database, the network.
// ---------------------------------------------------------------------------------------------

const VOCABULARY: readonly unknown[] = Object.values(INSTRUCTION_TYPE);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Programs and lines are both numbered from 1. */
function isOrdinal(value: unknown): boolean {
  return Number.isInteger(value) && Number(value) >= 1;
}

function isDuration(value: unknown): boolean {
  return Number.isFinite(value) && Number(value) > 0;
}

/**
 * A path is written right after the location the rover reported, so it has to open with a command:
 * numbers first would run into that location and send the rover somewhere else.
 */
const OPENS_WITH_A_COMMAND = /^\s*[a-z]/i;
/** Any location will do to find out whether a path leads somewhere. */
const SOMEWHERE: MapPoint = { x: 0, y: 0 };

function isDrivablePath(value: unknown): boolean {
  if (typeof value !== 'string' || !OPENS_WITH_A_COMMAND.test(value)) return false;
  try {
    // The first waypoint is the rover's own location: a path that adds none leads nowhere.
    return routeFrom(SOMEWHERE, value).length > 1;
  } catch {
    // It has a command the rover cannot drive, such as a curve.
    return false;
  }
}

export function isMapPoint(value: unknown): value is MapPoint {
  return isRecord(value) && Number.isFinite(value.x) && Number.isFinite(value.y);
}

/** Checks a step of a program file: a word of the language, with everything that word needs. */
export function isProgramStep(value: unknown): value is ProgramStep {
  if (!isRecord(value) || !VOCABULARY.includes(value.type)) return false;
  if (value.type !== INSTRUCTION_TYPE.MOVE) return true;
  return isDrivablePath(value.path) && isDuration(value.ETA);
}

/** Checks what the server reads from the database: a step that knows its place in a program. */
export function isStoredInstruction(value: unknown): value is StoredInstruction {
  return (
    isRecord(value) && isOrdinal(value.program) && isOrdinal(value.line) && isProgramStep(value)
  );
}

/** Checks what the rover receives from Mission Control. */
export function isRoverInstruction(value: unknown): value is RoverInstruction {
  if (!isRecord(value) || !isOrdinal(value.line) || !VOCABULARY.includes(value.type)) return false;
  if (value.type !== INSTRUCTION_TYPE.MOVE) return true;

  const { waypoints, etaMs } = value;
  const hasRoute = Array.isArray(waypoints) && waypoints.length > 0 && waypoints.every(isMapPoint);
  return hasRoute && isDuration(etaMs);
}
