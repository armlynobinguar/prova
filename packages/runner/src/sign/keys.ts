import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Keypair, StrKey } from '@stellar/stellar-sdk';
import { PROVA_DIR } from '../setup/files.ts';

/** The setting that gives runs a key of yours, e.g. a CI secret. */
export const REPORT_SECRET = 'PROVA_REPORT_SECRET';

/** The setting that gives stamps a testnet account of yours. */
export const STAMP_SECRET = 'PROVA_STAMP_SECRET';

export interface ReportKey {
  key: Keypair;
  /** `env`: PROVA_REPORT_SECRET. `file`: kept in .prova/keys. `created`: just made and kept there. */
  from: 'env' | 'file' | 'created';
  /** Where it is kept, when it is kept in a file. */
  file: string | null;
}

/**
 * The key runs are signed with: PROVA_REPORT_SECRET when it is set, so CI signs
 * with the key you gave it, or else one kept for this folder in
 * .prova/keys/report.json, made the first time. A secret that isn't a Stellar
 * secret seed is a mistake to say, not a reason to sign with another key.
 */
export function reportKey(
  cwd: string,
  env: Record<string, string | undefined> = process.env,
): Promise<ReportKey> {
  return keptKey(cwd, env, REPORT_SECRET, 'report.json');
}

/**
 * The testnet account stamps are sent from: PROVA_STAMP_SECRET, or one kept in
 * .prova/keys/stamp.json. It is its own key, so the report key never has to be
 * on a network.
 */
export function stampKey(
  cwd: string,
  env: Record<string, string | undefined> = process.env,
): Promise<ReportKey> {
  return keptKey(cwd, env, STAMP_SECRET, 'stamp.json');
}

async function keptKey(
  cwd: string,
  env: Record<string, string | undefined>,
  setting: string,
  name: string,
): Promise<ReportKey> {
  const given = env[setting]?.trim();
  if (given) {
    if (!StrKey.isValidEd25519SecretSeed(given))
      throw new Error(`${setting} must be a Stellar secret seed (S...). Run \`prova keys\` to make one.`);
    return { key: Keypair.fromSecret(given), from: 'env', file: null };
  }
  const dir = join(cwd, PROVA_DIR, 'keys');
  const file = join(dir, name);
  const saved = await readFile(file, 'utf8').catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return null;
    throw e;
  });
  if (saved !== null) {
    const secret = (JSON.parse(saved) as { secret?: unknown }).secret;
    if (typeof secret !== 'string' || !StrKey.isValidEd25519SecretSeed(secret))
      throw new Error(`${file} holds no Stellar secret seed: delete it and Prova makes a new key`);
    return { key: Keypair.fromSecret(secret), from: 'file', file };
  }
  const key = Keypair.random();
  await mkdir(dir, { recursive: true });
  // A secret: never in git, whatever the project's own .gitignore says.
  await writeFile(join(dir, '.gitignore'), '*\n');
  await writeFile(file, `${JSON.stringify({ public: key.publicKey(), secret: key.secret() }, null, 2)}\n`, {
    mode: 0o600,
    flag: 'wx',
  });
  return { key, from: 'created', file };
}
