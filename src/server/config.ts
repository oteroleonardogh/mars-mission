export interface Config {
  port: number;
  /** The network interface to listen on. The default keeps the app on this machine. */
  host: string;
  /** Connection string of a real MongoDB. Undefined means "use an in-memory one". */
  mongoUri: string | undefined;
  /** True in `npm run dev`: the browser app is served by Vite with hot reload. */
  dev: boolean;
}

const DEFAULT_PORT = 8080;
const DEFAULT_HOST = '127.0.0.1';

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  argv: readonly string[] = process.argv,
): Config {
  const port = env.PORT ? Number(env.PORT) : DEFAULT_PORT;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be a number between 0 and 65535, got "${env.PORT}"`);
  }

  return {
    port,
    host: env.HOST || DEFAULT_HOST,
    mongoUri: env.MONGODB_URI || undefined,
    dev: argv.includes('--dev'),
  };
}
