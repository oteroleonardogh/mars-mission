import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';

import { Server } from 'socket.io';
import { io as connect, type Socket } from 'socket.io-client';

import type {
  RoverInstruction,
  RoverToServerEvents,
  ServerToRoverEvents,
} from '../../shared/protocol.ts';
import type { InstructionRepository } from './instruction.ts';
import { attachMissionGateway, type GatewayLogger, type MissionServer } from './socket-gateway.ts';
import { createInMemoryInstructionRepository } from './testing.ts';

type RoverSocket = Socket<ServerToRoverEvents, RoverToServerEvents>;

const silent: GatewayLogger = { info() {}, error() {} };

/** Starts Mission Control on a free port and connects one rover to it. */
async function linkRover(
  t: TestContext,
  repository: InstructionRepository = createInMemoryInstructionRepository(),
  logger: GatewayLogger = silent,
): Promise<RoverSocket> {
  const httpServer = createServer();
  const io: MissionServer = new Server(httpServer);
  attachMissionGateway(io, repository, logger);
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));

  const { port } = httpServer.address() as AddressInfo;
  const rover: RoverSocket = connect(`http://localhost:${port}`, { transports: ['websocket'] });
  t.after(async () => {
    rover.disconnect();
    await io.close();
  });

  await new Promise<void>((resolve) => rover.once('connect', resolve));
  return rover;
}

function identify(rover: RoverSocket, nickname: string): Promise<string> {
  return new Promise((resolve) => rover.emit('identify', nickname, resolve));
}

/** The next instruction, or null when Mission Control stays silent. */
function nextInstruction(rover: RoverSocket): Promise<RoverInstruction | null> {
  return new Promise((resolve) => {
    const silence = setTimeout(() => {
      rover.off('instruction', onInstruction);
      resolve(null);
    }, 200);

    function onInstruction(instruction: RoverInstruction): void {
      clearTimeout(silence);
      resolve(instruction);
    }
    rover.once('instruction', onInstruction);
  });
}

test('Opportunity is accepted and receives the program one report at a time', async (t) => {
  const rover = await linkRover(t);

  assert.equal(await identify(rover, 'Opportunity'), 'Opportunity');

  rover.emit('location', { x: 100, y: 50 });
  assert.deepEqual(await nextInstruction(rover), {
    type: 'move',
    line: 1,
    waypoints: [
      { x: 100, y: 50 },
      { x: 110, y: 50 },
      { x: 110, y: 55 },
    ],
    etaMs: 1000,
  });

  rover.emit('location', { x: 110, y: 55 });
  assert.deepEqual(await nextInstruction(rover), { type: 'take_picture', line: 2 });

  rover.emit('location', { x: 110, y: 55, picture: 'img/mars3.jpg' });
  assert.deepEqual(await nextInstruction(rover), { type: 'end_of_mission', line: 3 });

  rover.emit('location', { x: 110, y: 55 });
  assert.equal(await nextInstruction(rover), null);
});

test('a rover with another nickname never receives the program', async (t) => {
  const rover = await linkRover(t);
  await identify(rover, 'Curiosity');

  rover.emit('location', { x: 100, y: 50 });

  assert.equal(await nextInstruction(rover), null);
});

test('a rover that did not identify itself never receives the program', async (t) => {
  const rover = await linkRover(t);

  rover.emit('location', { x: 100, y: 50 });

  assert.equal(await nextInstruction(rover), null);
});

test('a malformed report is ignored and does not consume a line', async (t) => {
  const rover = await linkRover(t);
  await identify(rover, 'Opportunity');

  // Deliberately wrong payload: the compiler would reject it, the network would not.
  rover.emit('location', { x: 'north', y: 50 } as never);
  assert.equal(await nextInstruction(rover), null);

  rover.emit('location', { x: 100, y: 50 });
  assert.equal((await nextInstruction(rover))?.line, 1);
});

test('a line that cannot be read is logged with its cause and leaves the rover waiting', async (t) => {
  const cause = new Error('Program 1, line 1 is not a valid instruction');
  const unreadable: InstructionRepository = {
    async findNext() {
      throw cause;
    },
    async list() {
      return [];
    },
  };
  const errors: unknown[][] = [];
  const logger: GatewayLogger = { info() {}, error: (...entry) => errors.push(entry) };
  const rover = await linkRover(t, unreadable, logger);
  await identify(rover, 'Opportunity');

  rover.emit('location', { x: 100, y: 50 });

  assert.equal(await nextInstruction(rover), null);
  assert.deepEqual(errors, [['Could not read the next instruction', cause]]);
});
