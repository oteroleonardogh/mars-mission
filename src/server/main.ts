import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';

import express from 'express';
import { Server } from 'socket.io';

import { loadConfig } from './config.ts';
import { connectDatabase, type Database } from './db.ts';
import { createHttpApp } from './http.ts';
import { DEFAULT_PROGRAM } from './mission/mission-control.ts';
import {
  createMongooseInstructionRepository,
  seedProgram,
} from './mission/mongoose-instruction-repository.ts';
import { attachMissionGateway, type MissionServer } from './mission/socket-gateway.ts';

const root = path.resolve(import.meta.dirname, '../..');
const config = loadConfig();

let database: Database;
try {
  database = await connectDatabase(config.mongoUri);
} catch (error) {
  // The message already says what to do; a stack trace would only bury it.
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
console.log(`Database: ${database.description}`);

const steps: unknown = JSON.parse(await readFile(path.join(root, 'data/program-1.json'), 'utf8'));
const seeded = await seedProgram(DEFAULT_PROGRAM, steps);
console.log(seeded ? 'Mars Rover program loaded in DB' : 'Mars Rover program already loaded in DB');

const repository = createMongooseInstructionRepository();
const app = createHttpApp(repository);
const server = createServer(app);
const io: MissionServer = new Server(server);
attachMissionGateway(io, repository);

/** Stops whatever serves the browser app. Only Vite has something to stop. */
let closeClient: () => Promise<void> = async () => {};

if (config.dev) {
  // One process, one port: Vite runs inside Express and shares its HTTP server for hot reload.
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    root,
    appType: 'spa',
    server: { middlewareMode: true, hmr: { server } },
  });
  app.use(vite.middlewares);
  closeClient = () => vite.close();
} else {
  const clientDir = path.join(root, 'dist/client');
  if (!existsSync(path.join(clientDir, 'index.html'))) {
    throw new Error('The browser app is not built yet. Run "npm start" or "npm run build" first.');
  }
  app.use(express.static(clientDir));
}

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${config.port} is already in use. Try another one: PORT=3000 npm start`);
  } else {
    console.error('The server stopped', error);
  }
  process.exitCode = 1;
  void shutdown();
});

server.listen(config.port, () => {
  console.log(`Mars mission control listening on http://localhost:${config.port}`);
});

let shuttingDown = false;

async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;

  await closeClient();
  await io.close();
  await database.close();
  console.log('Mars mission control stopped');
}

process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
