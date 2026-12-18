import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { reportKey } from '../src/sign/keys.ts';

const dir = () => mkdtempSync(join(tmpdir(), 'prova-keys-'));

describe('reportKey', () => {
  it('makes a key the first time, keeps it out of git and uses it after', async () => {
    const cwd = dir();
    const first = await reportKey(cwd, {});
    expect(first.from).toBe('created');
    expect(readFileSync(join(cwd, '.prova', 'keys', '.gitignore'), 'utf8')).toBe('*\n');
    const again = await reportKey(cwd, {});
    expect(again.from).toBe('file');
    expect(again.key.publicKey()).toBe(first.key.publicKey());
  });

  it('signs with PROVA_REPORT_SECRET when it is set', async () => {
    const key = Keypair.random();
    const got = await reportKey(dir(), { PROVA_REPORT_SECRET: ` ${key.secret()} ` });
    expect(got).toMatchObject({ from: 'env', file: null });
    expect(got.key.publicKey()).toBe(key.publicKey());
  });

  it('says when the secret or the file is wrong', async () => {
    await expect(reportKey(dir(), { PROVA_REPORT_SECRET: 'nope' })).rejects.toThrow(/secret seed/);
    const cwd = dir();
    await reportKey(cwd, {});
    writeFileSync(join(cwd, '.prova', 'keys', 'report.json'), '{"secret":"x"}');
    await expect(reportKey(cwd, {})).rejects.toThrow(/delete it/);
  });
});
