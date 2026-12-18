/**
 * Prints a fresh signing key and JWT secret for a local .env.
 * Usage: pnpm --filter @prova/anchor keys >> .env
 */
import { keysFile } from '../keys.ts';

process.stdout.write(keysFile());
