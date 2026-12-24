import mongoose from 'mongoose';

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

/** How long to look for the MongoDB at MONGODB_URI before giving up. */
const DEFAULT_TIMEOUT_MS = 5000;

function reason(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

async function connectTo(uri: string, timeoutMs: number): Promise<Database> {
  const description = describeUri(uri);
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: timeoutMs });
  } catch (cause) {
    await mongoose.disconnect().catch(() => undefined);
    throw new Error(
      `Cannot reach ${description} (${reason(cause)}). ` +
        'Check MONGODB_URI, or unset it to use the in-memory database.',
      { cause },
    );
  }
  return { description, close: () => mongoose.disconnect() };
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
  if (uri) return connectTo(uri, timeoutMs);

  const { MongoMemoryServer } = await import('mongodb-memory-server');
  let memoryServer;
  try {
    memoryServer = await MongoMemoryServer.create();
  } catch (cause) {
    throw new Error(
      `Could not start the in-memory MongoDB (${reason(cause)}). ` +
        'Its first start downloads MongoDB, so it needs internet access once. ' +
        'To use a MongoDB you already have, set MONGODB_URI.',
      { cause },
    );
  }
  try {
    await mongoose.connect(memoryServer.getUri('mars_mission'));
  } catch (cause) {
    await memoryServer.stop().catch(() => undefined);
    throw new Error(`Could not connect to the in-memory MongoDB (${reason(cause)}).`, { cause });
  }

  return {
    description: 'in-memory MongoDB (data is lost on exit; set MONGODB_URI to keep it)',
    async close() {
      await mongoose.disconnect();
      await memoryServer.stop();
    },
  };
}
