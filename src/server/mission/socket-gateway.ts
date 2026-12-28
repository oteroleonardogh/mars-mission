import type { Server, Socket } from 'socket.io';

import {
  isLocationReport,
  type LocationReport,
  ROVER_NICKNAME,
  type RoverToServerEvents,
  type ServerToRoverEvents,
} from '../../shared/protocol.ts';
import type { InstructionRepository } from './instruction.ts';
import { createRoverSession, type RoverSession } from './mission-control.ts';

const MAX_LOGGED_PICTURE_LENGTH = 200;

/** What the server remembers about a connection. */
export interface RoverSocketData {
  nickname?: string;
}

export type MissionServer = Server<
  RoverToServerEvents,
  ServerToRoverEvents,
  Record<string, never>,
  RoverSocketData
>;

type RoverLink = Socket<
  RoverToServerEvents,
  ServerToRoverEvents,
  Record<string, never>,
  RoverSocketData
>;

export interface GatewayLogger {
  info(message: string): void;
  error(message: string, cause?: unknown): void;
}

function logReport(report: LocationReport, logger: GatewayLogger): void {
  logger.info(`${ROVER_NICKNAME} sent location: (${report.x}, ${report.y})`);
  if (!report.picture) return;

  // The name comes from the network: keep it short and on one line in the log.
  const picture = JSON.stringify(report.picture.slice(0, MAX_LOGGED_PICTURE_LENGTH));
  logger.info(`Picture received with last location: ${picture}`);
}

/** Answers a report with the next line of the program, or with silence once it is over. */
async function sendNextInstruction(
  link: RoverLink,
  session: RoverSession,
  report: LocationReport,
  logger: GatewayLogger,
): Promise<void> {
  try {
    const instruction = await session.nextInstruction(report);
    if (instruction === null) {
      logger.info('There are no more program instructions to send');
      return;
    }
    logger.info(`Sending instruction ${instruction.line} (${instruction.type}) to Mars Rover`);
    link.emit('instruction', instruction);
  } catch (cause) {
    // The rover waits where it is. The cause names the line when the line is to blame.
    logger.error('Could not read the next instruction', cause);
  }
}

/**
 * Connects Socket.IO to the mission logic: a rover identifies itself, reports
 * where it is, and gets the next line of the program in return.
 */
export function attachMissionGateway(
  io: MissionServer,
  repository: InstructionRepository,
  logger: GatewayLogger = console,
): void {
  io.on('connection', (socket) => {
    // Every connection starts the program again from its first line.
    const session = createRoverSession(repository);

    // Payloads come from the network, so they are checked even though they are typed.
    socket.on('identify', (nickname: unknown, accepted: unknown) => {
      if (typeof nickname !== 'string' || typeof accepted !== 'function') return;
      socket.data.nickname = nickname;
      accepted(nickname);
    });

    socket.on('location', async (report: unknown) => {
      if (socket.data.nickname !== ROVER_NICKNAME || !isLocationReport(report)) return;

      logReport(report, logger);
      await sendNextInstruction(socket, session, report, logger);
    });

    socket.on('disconnect', () => {
      logger.info('Mars Rover link disconnected');
    });
  });
}
