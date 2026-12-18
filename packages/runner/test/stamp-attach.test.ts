import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { demoApp } from '../src/demo/app.ts';
import { RunStore } from '../src/runs/store.ts';
import { verifySigned, withSignature } from '../src/sign/signature.ts';
import { stampSigned } from '../src/stamp/attach.ts';
import { runApp } from '../src/suite.ts';
import { fakeHorizon } from './stamp-fake.ts';

describe('stamping signed reports', () => {
  it('stamps the signature’s digest, and the signature still holds', async () => {
    const horizon = fakeHorizon();
    const signed = withSignature({ app: 'Acme', struck: 1 }, Keypair.random());
    const stamped = await stampSigned(signed, Keypair.random(), horizon.options);
    expect(stamped.stamp.digest).toBe(signed.signature.digest);
    expect(verifySigned(stamped).ok).toBe(true);
  });

  it('refuses a report that isn’t signed, or was changed', async () => {
    const horizon = fakeHorizon();
    await expect(stampSigned({ app: 'Acme' }, Keypair.random(), horizon.options)).rejects.toThrow(
      'Only a signed report can be stamped: The report isn’t signed',
    );
    const signed = withSignature({ app: 'Acme', struck: 1 }, Keypair.random());
    await expect(stampSigned({ ...signed, struck: 2 }, Keypair.random(), horizon.options)).rejects.toThrow(
      /changed after it was signed/,
    );
    expect(horizon.txs.size).toBe(0);
  });

  it('keeps the stamp in a kept run, and the list says it was stamped', async () => {
    const horizon = fakeHorizon();
    const store = new RunStore(mkdtempSync(join(tmpdir(), 'prova-stamp-')));
    const run = await store.save(
      await runApp(demoApp(), { only: ['sep1.toml'] }),
      { source: 'cli', commit: null },
      Keypair.random(),
    );
    const { stamp } = await stampSigned(run, Keypair.random(), horizon.options);
    await store.addStamp(run.id, stamp);
    expect(verifySigned(await store.get(run.id)).ok).toBe(true);
    const [summary] = (await store.list()).runs;
    expect(summary!.seal).toMatchObject({
      state: 'signed',
      stamp: { txHash: stamp.txHash, ledger: 1001, explorer: stamp.explorer },
    });
    expect(await store.addStamp('20990101T000000000Z-000000', stamp)).toBeNull();
  });
});
