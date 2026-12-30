/**
 * Wire contract between Mission Control (the server) and the rover (the browser).
 * Both sides import these types, so a change here is checked at compile time.
 *
 * One round of the conversation:
 *
 *     rover            --identify-->     Mission Control    once, after connecting
 *     rover            --location-->     Mission Control    "I am here, what is next?"
 *     Mission Control  --instruction-->  rover              the next line of the program
 *
 * The last two repeat until the program is over. What an instruction can say is defined in
 * instruction-language.ts.
 */
import { isMapPoint, type MapPoint, type RoverInstruction } from './instruction-language.ts';

export {
  INSTRUCTION_TYPE,
  isMapPoint,
  type ActionInstruction,
  type InstructionType,
  type MapPoint,
  type MoveInstruction,
  type RoverInstruction,
} from './instruction-language.ts';

/** Mission Control only sends the program to the rover that identifies with this nickname. */
export const ROVER_NICKNAME = 'Opportunity';

/** Sent by the rover every time it finishes an instruction. It asks for the next one. */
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

export function isLocationReport(value: unknown): value is LocationReport {
  if (!isMapPoint(value)) return false;
  const picture = (value as LocationReport).picture;
  return picture === undefined || typeof picture === 'string';
}
