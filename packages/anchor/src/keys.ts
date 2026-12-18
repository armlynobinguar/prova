import { randomBytes } from 'node:crypto';
import { Keypair } from '@stellar/stellar-sdk';

/** A signing key and a JWT secret nobody has used, by the names the anchor reads them under. */
export function newKeys() {
  const signer = Keypair.random();
  return {
    account: signer.publicKey(),
    env: { PROVA_SIGNING_SECRET: signer.secret(), PROVA_JWT_SECRET: randomBytes(32).toString('hex') },
  };
}

/** Those keys as lines for a .env file. */
export function keysFile(): string {
  const { account, env } = newKeys();
  const lines = Object.entries(env).map(([name, value]) => `${name}=${value}`);
  return [`# SEP-10 signing key, public: ${account}`, ...lines, ''].join('\n');
}
