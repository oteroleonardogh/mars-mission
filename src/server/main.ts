import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type Server as HttpServer } from 'node:http';
import path from 'node:path';

import express, { type Express } from 'express';
import { Server } from 'socket.io';

import { loadConfig } from './config.ts';
import { connectDatabase, type Database } from './db.ts';
import { messageOf } from './errors.ts';
import { createHttpApp } from './http.ts';
import { DEFAULT_PROGRAM } from './mission/mission-control.ts';
import {
  createMongooseInstructionRepository,
  seedProgram,
} from './mission/mongoose-instruction-repository.ts';
import { attachMissionGateway, type MissionServer } from './mission/socket-gateway.ts';

/** Everything that has to be stopped again when the process ends. */
interface MissionControl {
  server: HttpServer;
  io: MissionServer;
  /** Stops whatever serves the browser app. Only Vite has something to stop. */
  closeClient(): Promise<void>;
}

const root = path.resolve(import.meta.dirname, '../..');
const config = loadConfig();

/** Stores the shipped program in the database, unless it is already there. */
async function loadProgram(): Promise<void> {
  const steps: unknown = JSON.parse(await readFile(path.join(root, 'data/program-1.json'), 'utf8'));
  const seeded = await seedProgram(DEFAULT_PROGRAM, steps);
  console.log(seeded ? 'Mars Rover program loaded in DB' : 'Mars Rover program already loaded in DB');
}

/** Serves the browser app from its source, with hot reload. Returns how to stop doing it. */
async function serveClientSource(app: Express, server: HttpServer): Promise<() => Promise<void>> {
  // One process, one port: Vite runs inside Express and shares its HTTP server for hot reload.
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    root,
    appType: 'spa',
    server: { middlewareMode: true, hmr: { server } },
  });
  app.use(vite.middlewares);
  return () => vite.close();
}

/** Serves the browser app that `npm run build` left in dist/client. */
function serveBuiltClient(app: Express): void {
  const clientDir = path.join(root, 'dist/client');
  if (!existsSync(path.join(clientDir, 'index.html'))) {
    throw new Error('The browser app is not built yet. Run "npm start" or "npm run build" first.');
  }
  app.use(express.static(clientDir));
}

/** Puts the pieces together: the program, the JSON API, the rover's link and the browser app. */
async function createMissionControl(): Promise<MissionControl> {
  await loadProgram();

  const repository = createMongooseInstructionRepository();
  const app = createHttpApp(repository);
  const server = createServer(app);
  const io: MissionServer = new Server(server);
  attachMissionGateway(io, repository);

  if (config.dev) return { server, io, closeClient: await serveClientSource(app, server) };

  serveBuiltClient(app);
  return { server, io, closeClient: async () => {} };
}

// A failed start ends in one line that says what to do: a stack trace would only bury it.
let database: Database;
try {
  database = await connectDatabase(config.mongoUri);
} catch (error) {
  console.error(messageOf(error));
  process.exit(1);
}
console.log(`Database: ${database.description}`);

let missionControl: MissionControl;
try {
  missionControl = await createMissionControl();
} catch (error) {
  console.error(`Mission control could not start: ${messageOf(error)}`);
  // The database is already up: stop it, or an in-memory MongoDB would be left running.
  await database.close().catch(() => undefined);
  process.exit(1);
}
const { server, io, closeClient } = missionControl;

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${config.port} is already in use. Try another one: PORT=3000 npm start`);
  } else {
    console.error('The server stopped', error);
  }
  process.exitCode = 1;
  void shutdown();
});

server.listen(config.port, config.host, () => {
  console.log(`Mars mission control listening on http://localhost:${config.port}`);
});

let shuttingDown = false;

async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;

  // Every part is stopped even if an earlier one fails, so the database is never left running.
  for (const stop of [closeClient, () => io.close(), () => database.close()]) {
    try {
      await stop();
    } catch (error) {
      console.error('Mission control did not stop cleanly', error);
      process.exitCode = 1;
    }
  }
  console.log('Mars mission control stopped');
}

process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
