/** Where Mission Control gets its programs from. The language they are written in is shared. */
import {
  isProgramStep,
  isStoredInstruction,
  type StoredInstruction,
} from '../../shared/instruction-language.ts';

export type { ProgramStep, StoredInstruction } from '../../shared/instruction-language.ts';

/** Port the mission logic depends on. MongoDB is one implementation of it. */
export interface InstructionRepository {
  /**
   * The instruction of `program` that follows `afterLine`, or null when the program is over.
   * Rejects when that line is malformed.
   */
  findNext(program: number, afterLine: number): Promise<StoredInstruction | null>;
  /**
   * Every instruction of `program`, in order. Empty when the program does not exist.
   * Rejects when any line is malformed.
   */
  list(program: number): Promise<StoredInstruction[]>;
}

/** Validates the content of a program file and numbers its lines from 1. */
export function toProgram(program: number, steps: unknown): StoredInstruction[] {
  if (!Array.isArray(steps)) throw new Error('A mission program must be a list of instructions');

  return steps.map((step: unknown, index) => {
    const line = index + 1;
    if (!isProgramStep(step)) throw malformedLine(program, line);
    return { ...step, program, line };
  });
}

/**
 * Validates a document read from the database. The app only stores valid lines, but nothing stops
 * someone from editing the collection by hand.
 */
export function toStoredInstruction(document: unknown): StoredInstruction {
  if (isStoredInstruction(document)) return document;

  const { program, line } = (document ?? {}) as Partial<Record<'program' | 'line', unknown>>;
  throw malformedLine(program, line);
}

function malformedLine(program: unknown, line: unknown): Error {
  return new Error(`Program ${program}, line ${line} is not a valid instruction`);
}
