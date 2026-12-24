import { routeFrom } from '../../shared/path.ts';
import { INSTRUCTION_TYPE, type MapPoint, type RoverInstruction } from '../../shared/protocol.ts';
import type { InstructionRepository, StoredInstruction } from './instruction.ts';

/** The program every rover runs. The original demo shipped a single one. */
export const DEFAULT_PROGRAM = 1;

/** Mission Control's view of one connected rover: which line of the program comes next. */
export interface RoverSession {
  /**
   * The next instruction for a rover that reports being at `location`,
   * or null once the program has no more lines.
   */
  nextInstruction(location: MapPoint): Promise<RoverInstruction | null>;
}

function toRoverInstruction(stored: StoredInstruction, location: MapPoint): RoverInstruction {
  if (stored.type !== INSTRUCTION_TYPE.MOVE) return { type: stored.type, line: stored.line };

  return {
    type: stored.type,
    line: stored.line,
    waypoints: routeFrom(location, stored.path ?? ''),
    etaMs: stored.ETA ?? 0,
  };
}

export function createRoverSession(
  repository: InstructionRepository,
  program: number = DEFAULT_PROGRAM,
): RoverSession {
  let lastLine = 0;
  // Reports are answered one at a time: two that arrive together must get
  // consecutive lines, never the same line twice.
  let queue: Promise<unknown> = Promise.resolve();

  async function advance(location: MapPoint): Promise<RoverInstruction | null> {
    const stored = await repository.findNext(program, lastLine);
    if (stored === null) return null;

    lastLine = stored.line;
    return toRoverInstruction(stored, location);
  }

  return {
    nextInstruction(location) {
      const answer = queue.then(() => advance(location));
      queue = answer.catch(() => undefined);
      return answer;
    },
  };
}
