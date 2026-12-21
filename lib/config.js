import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Reads settings from the environment (and a local .env file, if there is one). */
export function loadConfig() {
  try {
    // Values already set in the environment win over the file.
    process.loadEnvFile(path.join(ROOT, '.env'));
  } catch {
    /* no .env file: fine */
  }
  const env = process.env;
  return {
    port: Number(env.PORT) || 3000,
    host: env.HOST || '0.0.0.0',
    dataDir: path.resolve(ROOT, env.DATA_DIR || 'data'),
    appName: (env.APP_NAME || 'Team Tracker').trim().slice(0, 60) || 'Team Tracker',
    // 'auto' marks the cookie Secure whenever the request came over HTTPS (directly or via the proxy).
    cookieSecure: env.COOKIE_SECURE === 'true' ? true : env.COOKIE_SECURE === 'false' ? false : 'auto',
    trustProxy: env.TRUST_PROXY === 'true',
    sessionDays: Math.max(1, Number(env.SESSION_DAYS) || 30),
  };
}

export const dbPath = (config) => path.join(config.dataDir, 'tracker.db');
