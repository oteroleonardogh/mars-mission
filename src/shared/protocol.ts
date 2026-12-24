/**
 * Wire contract between Mission Control (the server) and the rover (the browser).
 * Both sides import these types, so a change here is checked at compile time.
 */

export const INSTRUCTION_TYPE = {
  MOVE: 'move',
  TAKE_PICTURE: 'take_picture',
  TERRAIN_TEST: 'terrain_test',
  END_OF_MISSION: 'end_of_mission',
} as const;

export type InstructionType = (typeof INSTRUCTION_TYPE)[keyof typeof INSTRUCTION_TYPE];

/** Mission Control only sends the program to the rover that identifies with this nickname. */
export const ROVER_NICKNAME = 'Opportunity';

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
  /** Milliseconds the rover has to complete the leg. */
  etaMs: number;
}

export interface ActionInstruction {
  type: Exclude<InstructionType, typeof INSTRUCTION_TYPE.MOVE>;
  line: number;
}

export type RoverInstruction = MoveInstruction | ActionInstruction;

/** Sent by the rover every time it finishes an instruction. */
export interface LocationReport extends MapPoint {
  /** URL of the picture taken at this location, when the instruction was `take_picture`. */
  picture?: string;
}

export interface ServerToRoverEvents {
  instruction: (instruction: RoverInstruction) => void;
}

export interface RoverToServerEvents {
  identify: (nickname: string, accepted: (nickname: string) => void) => void;
  location: (report: LocationReport) => void;
}

export function isMapPoint(value: unknown): value is MapPoint {
  if (typeof value !== 'object' || value === null) return false;
  const point = value as Record<string, unknown>;
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

export function isLocationReport(value: unknown): value is LocationReport {
  if (!isMapPoint(value)) return false;
  const picture = (value as LocationReport).picture;
  return picture === undefined || typeof picture === 'string';
}
