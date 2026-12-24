import { toProgram, type InstructionRepository, type StoredInstruction } from './instruction.ts';

/** A short program that covers a move, an action and the end of the mission. */
export const SAMPLE_PROGRAM: StoredInstruction[] = toProgram(1, [
  { type: 'move', path: 'l10,0l0,5', ETA: 1000 },
  { type: 'take_picture' },
  { type: 'end_of_mission' },
]);

/** The repository port backed by an array, for tests that do not need MongoDB. */
export function createInMemoryInstructionRepository(
  instructions: StoredInstruction[] = SAMPLE_PROGRAM,
): InstructionRepository {
  const inProgram = (program: number) =>
    instructions.filter((instruction) => instruction.program === program);

  return {
    async findNext(program, afterLine) {
      return inProgram(program).find((instruction) => instruction.line > afterLine) ?? null;
    },
    async list(program) {
      return inProgram(program);
    },
  };
}
