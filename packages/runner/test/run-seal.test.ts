import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { demoApp } from '../src/demo/app.ts';
import { RunStore } from '../src/runs/store.ts';
import type { StoredRun } from '../src/runs/types.ts';
import { verifySigned } from '../src/sign/signature.ts';
import { runApp } from '../src/suite.ts';

const origin = { source: 'cli' as const, commit: { sha: 'abc', branch: 'main', dirty: false } };

describe('signed runs', () => {
  it('signs a run as it is kept, commit and all, and says so in the list', async () => {
    const store = new RunStore(mkdtempSync(join(tmpdir(), 'prova-seal-')));
    const key = Keypair.random();
    const report = await runApp(demoApp(), { only: ['sep10.jwt-expires'] });
    const run = await store.save(report, origin, key);
    expect(verifySigned(await store.get(run.id), { signer: key.publicKey() }).ok).toBe(true);
    const [summary] = (await store.list()).runs;
    expect(summary!.seal).toEqual({
      state: 'signed',
      signer: key.publicKey(),
      message: `Signed by ${key.publicKey()}`,
    });

    // A refusal turned into a pass by hand.
    const file = join(store.dir, `${run.id}.json`);
    const kept = JSON.parse(readFileSync(file, 'utf8')) as StoredRun;
    kept.report.results[0]!.verdict = 'struck';
    kept.report.refused = 0;
    kept.commit!.sha = 'abcdef';
    writeFileSync(file, JSON.stringify(kept));
    const [edited] = (await store.list()).runs;
    expect(edited!.seal).toMatchObject({ state: 'changed', signer: key.publicKey() });
  });

  it('keeps runs without a key unsigned', async () => {
    const store = new RunStore(mkdtempSync(join(tmpdir(), 'prova-seal-')));
    await store.save(await runApp(demoApp(), { only: ['sep1.toml'] }), origin);
    const [summary] = (await store.list()).runs;
    expect(summary!.seal).toMatchObject({ state: 'unsigned', signer: null });
  });
});
