/**
 * Prints a fresh signing key and JWT secret for a local .env.
 * Usage: pnpm --filter @prova/anchor keys >> .env
 */
import { randomBytes } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';

const signer = Keypair.random();
process.stdout.write(
  [
    `# SEP-10 signing key, public: ${signer.publicKey()}`,
    `PROVA_SIGNING_SECRET=${signer.secret()}`,
    `PROVA_JWT_SECRET=${randomBytes(32).toString('hex')}`,
    '',
  ].join('\n'),
);
