export interface Config {
  port: number;
  /** Connection string of a real MongoDB. Undefined means "use an in-memory one". */
  mongoUri: string | undefined;
  /** True in `npm run dev`: the browser app is served by Vite with hot reload. */
  dev: boolean;
}

const DEFAULT_PORT = 8080;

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
    mongoUri: env.MONGODB_URI || undefined,
    dev: argv.includes('--dev'),
  };
}
