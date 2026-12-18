import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { verifySigned } from '../src/sign/signature.ts';
import { demoApp } from '../src/demo/app.ts';
import { toJson } from '../src/report/json.ts';
import { runApp } from '../src/suite.ts';
import type { RunReport } from '../src/types.ts';

describe('toJson', () => {
  it('round-trips the whole report, evidence included', async () => {
    const report = await runApp(demoApp(), { only: ['sep10.jwt-expires'] });
    const parsed = JSON.parse(toJson(report)) as RunReport;
    expect(parsed.version).toBe(1);
    expect(parsed.refused).toBe(1);
    expect(parsed.results[0]!.evidence.calls.length).toBeGreaterThan(0);
  });

  it('can leave the raw evidence out and keep the cited lines', async () => {
    const report = await runApp(demoApp(), { only: ['sep10.jwt-expires'] });
    const [r] = (JSON.parse(toJson(report, { evidence: false })) as RunReport).results;
    expect(r).not.toHaveProperty('evidence');
    expect(r!.cited.length).toBeGreaterThan(0);
  });

  it('signs what the file holds, with or without the evidence', async () => {
    const report = await runApp(demoApp(), { only: ['sep1.toml'] });
    const key = Keypair.random();
    for (const evidence of [true, false]) {
      const file = JSON.parse(toJson(report, { evidence, key })) as unknown;
      expect(verifySigned(file, { signer: key.publicKey() }).ok).toBe(true);
    }
    expect(JSON.parse(toJson(report))).not.toHaveProperty('signature');
  });
});
