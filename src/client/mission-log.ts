/**
 * What the mission log says about each step of the exchange with Mission Control:
 *
 *     ↓ an instruction arrives, the rover carries it out, ↑ the rover reports back
 *
 * Every line is short enough to fit in the panel without wrapping.
 * Only text in here, no DOM, so it can be tested on its own.
 */
import {
  INSTRUCTION_TYPE,
  type InstructionType,
  type LocationReport,
  type MapPoint,
  type RoverInstruction,
} from '../shared/protocol.ts';
import { meters } from './hud.ts';

const EXECUTION: Record<InstructionType, string> = {
  [INSTRUCTION_TYPE.MOVE]: 'Driving the route',
  [INSTRUCTION_TYPE.TAKE_PICTURE]: 'Taking a picture',
  [INSTRUCTION_TYPE.TERRAIN_TEST]: 'Not implemented on this rover: skipped',
  [INSTRUCTION_TYPE.END_OF_MISSION]: 'End of the Mars mission',
};

/** The length of a route on the flat map, in map units. */
function routeLength(waypoints: readonly MapPoint[]): number {
  return waypoints.reduce((total, { x, y }, index) => {
    const previous = waypoints[index - 1];
    return previous ? total + Math.hypot(x - previous.x, y - previous.y) : total;
  }, 0);
}

/** An instruction that just arrived, the way the language writes it, and what it carries. */
export function describeInstruction(instruction: RoverInstruction): string {
  const arrival = `↓ Got #${instruction.line} ${instruction.type}`;
  if (instruction.type !== INSTRUCTION_TYPE.MOVE) return arrival;

  const { waypoints } = instruction;
  const noun = waypoints.length === 1 ? 'waypoint' : 'waypoints';
  return `${arrival}: ${waypoints.length} ${noun}, ${meters(routeLength(waypoints))}`;
}

/** What the rover does about an instruction. */
export function describeExecution(type: InstructionType): string {
  return EXECUTION[type];
}

/** What the rover sent back when it was done. */
export function describeReport({ x, y, picture }: LocationReport): string {
  return `↑ Sent location (${x}, ${y})${picture ? ' + picture' : ''}`;
}
