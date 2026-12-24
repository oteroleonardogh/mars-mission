import { INSTRUCTION_TYPE, type InstructionType } from '../../shared/protocol.ts';

/**
 * One line of a mission program, as it is stored.
 * The field names match the documents the original app wrote to MongoDB, so a
 * database seeded years ago is still readable.
 */
export interface StoredInstruction {
  program: number;
  line: number;
  type: InstructionType;
  /** Path to drive, relative to the rover's current location. Only for `move`. */
  path?: string;
  /** Milliseconds allowed for the move. Only for `move`. */
  ETA?: number;
}

/** What a program file contains: the instructions without their position. */
export type ProgramStep = Omit<StoredInstruction, 'program' | 'line'>;

/** Port the mission logic depends on. MongoDB is one implementation of it. */
export interface InstructionRepository {
  /** The instruction of `program` that follows `afterLine`, or null when the program is over. */
  findNext(program: number, afterLine: number): Promise<StoredInstruction | null>;
  /** Every instruction of `program`, in order. Empty when the program does not exist. */
  list(program: number): Promise<StoredInstruction[]>;
}

const KNOWN_TYPES: readonly string[] = Object.values(INSTRUCTION_TYPE);

function isProgramStep(value: unknown): value is ProgramStep {
  if (typeof value !== 'object' || value === null) return false;
  const step = value as Record<string, unknown>;
  if (typeof step.type !== 'string' || !KNOWN_TYPES.includes(step.type)) return false;
  if (step.type !== INSTRUCTION_TYPE.MOVE) return true;
  return typeof step.path === 'string' && typeof step.ETA === 'number' && step.ETA > 0;
}

/** Validates the content of a program file and numbers its lines from 1. */
export function toProgram(program: number, steps: unknown): StoredInstruction[] {
  if (!Array.isArray(steps)) throw new Error('A mission program must be a list of instructions');

  return steps.map((step, index) => {
    const line = index + 1;
    if (!isProgramStep(step)) {
      throw new Error(`Program ${program}, line ${line} is not a valid instruction`);
    }
    return { ...step, program, line };
  });
}
