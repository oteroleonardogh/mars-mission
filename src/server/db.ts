import mongoose from 'mongoose';

import { messageOf } from './errors.ts';

/** How long to look for the MongoDB at MONGODB_URI before giving up. */
const DEFAULT_TIMEOUT_MS = 5000;
const MEMORY_DATABASE_NAME = 'mars_mission';

export interface Database {
  /** Where the data lives, safe to print. */
  description: string;
  close(): Promise<void>;
}

/** A connection string without its credentials. */
function describeUri(uri: string): string {
  try {
    const { host, pathname } = new URL(uri);
    return `MongoDB at ${host}${pathname}`;
  } catch {
    return 'MongoDB at MONGODB_URI';
  }
}

async function connectTo(uri: string, timeoutMs: number): Promise<Database> {
  const description = describeUri(uri);
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: timeoutMs });
  } catch (cause) {
    await mongoose.disconnect().catch(() => undefined);
    throw new Error(
      `Cannot reach ${description} (${messageOf(cause)}). ` +
        'Check MONGODB_URI, or unset it to use the in-memory database.',
      { cause },
    );
  }
  return { description, close: () => mongoose.disconnect() };
}

/** Starts a MongoDB that lives as long as this process, and connects to it. */
async function connectInMemory(): Promise<Database> {
  const { MongoMemoryServer } = await import('mongodb-memory-server');
  let memoryServer;
  try {
    memoryServer = await MongoMemoryServer.create();
  } catch (cause) {
    throw new Error(
      `Could not start the in-memory MongoDB (${messageOf(cause)}). ` +
        'Its first start downloads MongoDB, so it needs internet access once. ' +
        'To use a MongoDB you already have, set MONGODB_URI.',
      { cause },
    );
  }
  try {
    await mongoose.connect(memoryServer.getUri(MEMORY_DATABASE_NAME));
  } catch (cause) {
    await memoryServer.stop().catch(() => undefined);
    throw new Error(`Could not connect to the in-memory MongoDB (${messageOf(cause)}).`, { cause });
  }

  return {
    description: 'in-memory MongoDB (data is lost on exit; set MONGODB_URI to keep it)',
    async close() {
      await mongoose.disconnect();
      await memoryServer.stop();
    },
  };
}

/**
 * Connects Mongoose to `uri`. Without one it starts a throwaway MongoDB in
 * memory, so the demo runs on a machine that has no database installed.
 * A failure is reported as one message that says what to do about it.
 */
export async function connectDatabase(
  uri: string | undefined,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<Database> {
  return uri ? connectTo(uri, timeoutMs) : connectInMemory();
}
