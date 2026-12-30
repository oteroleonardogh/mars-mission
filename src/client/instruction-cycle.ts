/**
 * The three steps the rover repeats until the program is over: `receive` an instruction,
 * `execute` it, `report` back. The report is what makes Mission Control send the next one.
 *
 * The steps know nothing about the screen or the network: they are handed what they need,
 * so a test can stand in for the rover and for the link.
 */
import { isRoverInstruction } from '../shared/instruction-language.ts';
import {
  INSTRUCTION_TYPE,
  type LocationReport,
  type MapPoint,
  type RoverInstruction,
} from '../shared/protocol.ts';
import { describeExecution, describeInstruction, describeReport } from './mission-log.ts';

/** What the steps need from the rover, from its link and from the mission log. */
export interface InstructionCycleParts {
  location(): MapPoint;
  drive(waypoints: MapPoint[], etaMs: number, onArrival: () => void): void;
  /** Takes a picture and hands over its name once it is taken. */
  takePicture(onTaken: (picture: string) => void): void;
  /** Hands a checked instruction over to `execute`, now or once the rover can start. */
  queue(instruction: RoverInstruction): void;
  send(report: LocationReport): void;
  log(line: string): void;
}

export interface InstructionCycle {
  receive(message: unknown): void;
  execute(instruction: RoverInstruction): void;
  report(picture?: string): void;
}

export function createInstructionCycle(parts: InstructionCycleParts): InstructionCycle {
  /** Step 1: an instruction arrives. It comes from the network, so it is checked. */
  function receive(message: unknown): void {
    if (!isRoverInstruction(message)) {
      parts.log('↓ Got an unreadable instruction: waiting here');
      return;
    }

    parts.log(describeInstruction(message));
    parts.queue(message);
  }

  /** Step 2: the rover carries it out. Every instruction ends in exactly one report. */
  function execute(instruction: RoverInstruction): void {
    parts.log(describeExecution(instruction.type));
    switch (instruction.type) {
      case INSTRUCTION_TYPE.MOVE:
        parts.drive(instruction.waypoints, instruction.etaMs, () => report());
        break;
      case INSTRUCTION_TYPE.TAKE_PICTURE:
        parts.takePicture(report);
        break;
      case INSTRUCTION_TYPE.TERRAIN_TEST:
      case INSTRUCTION_TYPE.END_OF_MISSION:
        // Nothing to do on this rover.
        report();
        break;
    }
  }

  /** Step 3: the rover says where it is, which asks for the next instruction. */
  function report(picture?: string): void {
    const location = parts.location();
    const message: LocationReport = picture ? { ...location, picture } : location;
    parts.send(message);
    parts.log(describeReport(message));
  }

  return { receive, execute, report };
}
