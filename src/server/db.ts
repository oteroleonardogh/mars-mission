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

/**
 * Connects Mongoose to `uri`. Without one it starts a throwaway MongoDB in
 * memory, so the demo runs on a machine that has no database installed.
 */
export async function connectDatabase(uri: string | undefined): Promise<Database> {
  if (uri) {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    return { description: describeUri(uri), close: () => mongoose.disconnect() };
  }

  const { MongoMemoryServer } = await import('mongodb-memory-server');
  const memoryServer = await MongoMemoryServer.create();
  await mongoose.connect(memoryServer.getUri('mars_mission'));

  return {
    description: 'in-memory MongoDB (data is lost on exit; set MONGODB_URI to keep it)',
    async close() {
      await mongoose.disconnect();
      await memoryServer.stop();
    },
  };
}
