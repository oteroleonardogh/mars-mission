/**
 * The whole mission, from MongoDB to the rover and back, through the same doors the app uses.
 * Read it to follow the data: a program is stored, a rover connects, and every report it sends
 * releases exactly one instruction.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test, type TestContext } from 'node:test';

import { Server } from 'socket.io';
import { io as connect, type Socket } from 'socket.io-client';

import type {
  MapPoint,
  RoverInstruction,
  RoverToServerEvents,
  ServerToRoverEvents,
} from '../../shared/protocol.ts';
import { connectDatabase, type Database } from '../db.ts';
import { DEFAULT_PROGRAM } from './mission-control.ts';
import {
  createMongooseInstructionRepository,
  seedProgram,
} from './mongoose-instruction-repository.ts';
import { attachMissionGateway, type MissionServer } from './socket-gateway.ts';

const LANDING_SITE: MapPoint = { x: 238.8, y: 62.44 };
const PICTURE = '/img/mars3.jpg';
const PROGRAM_OVER = 'There are no more program instructions to send';

let database: Database;

before(async () => {
  database = await connectDatabase(undefined);
  const programFile = new URL('../../../data/program-1.json', import.meta.url);
  await seedProgram(DEFAULT_PROGRAM, JSON.parse(await readFile(programFile, 'utf8')));
});

after(() => database.close());

interface MissionLink {
  rover: Socket<ServerToRoverEvents, RoverToServerEvents>;
  /** Every instruction the rover got since it connected. */
  received: RoverInstruction[];
  /** Every line Mission Control wrote to its log. */
  serverLog: string[];
  identify(nickname: string): Promise<string>;
  /** Resolves when Mission Control says the program is over. */
  programOver: Promise<void>;
}

/** Starts Mission Control on a free port and connects one rover to it. */
async function linkRover(t: TestContext): Promise<MissionLink> {
  const serverLog: string[] = [];
  const httpServer = createServer();
  const io: MissionServer = new Server(httpServer);
  const programOver = new Promise<void>((resolve, reject) => {
    attachMissionGateway(io, createMongooseInstructionRepository(), {
      info(message) {
        serverLog.push(message);
        if (message === PROGRAM_OVER) resolve();
      },
      error: (message, cause) => reject(new Error(message, { cause })),
    });
  });
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));

  const { port } = httpServer.address() as AddressInfo;
  const rover: MissionLink['rover'] = connect(`http://127.0.0.1:${port}`, {
    transports: ['websocket'],
  });
  t.after(async () => {
    rover.disconnect();
    await io.close();
  });

  const received: RoverInstruction[] = [];
  rover.on('instruction', (instruction) => received.push(instruction));
  await new Promise<void>((resolve) => rover.once('connect', resolve));

  return {
    rover,
    received,
    serverLog,
    identify: (nickname) => new Promise((resolve) => rover.emit('identify', nickname, resolve)),
    programOver,
  };
}

test('one report releases one instruction, from the first line to the end of the mission', async (t) => {
  const { rover, received, serverLog, identify, programOver } = await linkRover(t);
  let location = LANDING_SITE;
  let reports = 0;

  function report(picture?: string): void {
    reports++;
    rover.emit('location', picture ? { ...location, picture } : location);
  }

  // A rover with no engine: it gets to the end of every route at once, and reports.
  rover.on('instruction', (instruction) => {
    if (instruction.type === 'move') {
      assert.deepEqual(instruction.waypoints[0], location, `line ${instruction.line} starts here`);
      location = instruction.waypoints.at(-1) ?? location;
    }
    report(instruction.type === 'take_picture' ? PICTURE : undefined);
  });

  assert.equal(await identify('Opportunity'), 'Opportunity');
  assert.deepEqual(received, [], 'nothing is sent before the first report');
  report();
  await programOver;

  assert.deepEqual(
    received.map(({ line, type }) => `${line} ${type}`),
    [
      '1 move',
      '2 take_picture',
      '3 move',
      '4 move',
      '5 take_picture',
      '6 move',
      '7 terrain_test',
      '8 move',
      '9 move',
      '10 take_picture',
      '11 end_of_mission',
    ],
  );
  // The first report asks for line 1, and the last one learns that there is nothing left.
  assert.equal(reports, received.length + 1);
  assert.deepEqual([location.x.toFixed(1), location.y.toFixed(1)], ['314.5', '756.2']);

  const withPrefix = (prefix: string) => serverLog.filter((line) => line.startsWith(prefix));
  assert.equal(withPrefix('Opportunity sent location').length, reports);
  assert.equal(withPrefix('Sending instruction').length, received.length);
  assert.deepEqual(
    withPrefix('Picture received'),
    Array(3).fill(`Picture received with last location: "${PICTURE}"`),
  );
});

test('a rover with another nickname gets no program, and uses up none of it', async (t) => {
  const { rover, received, serverLog, identify } = await linkRover(t);

  // It is greeted like any other, but its reports are not answered.
  assert.equal(await identify('Curiosity'), 'Curiosity');
  rover.emit('location', LANDING_SITE);

  // The same link, now as Opportunity and from another place. Messages keep their order, so an
  // answer to Curiosity would arrive first, and it would start at the landing site.
  await identify('Opportunity');
  const elsewhere: MapPoint = { x: 100, y: 50 };
  const answered = new Promise<void>((resolve) => rover.once('instruction', () => resolve()));
  rover.emit('location', elsewhere);
  await answered;

  const [first] = received;
  assert.equal(received.length, 1);
  assert.ok(first?.type === 'move');
  assert.equal(first.line, 1);
  assert.deepEqual(first.waypoints[0], elsewhere);
  assert.equal(serverLog.filter((line) => line.includes('sent location')).length, 1);
});
