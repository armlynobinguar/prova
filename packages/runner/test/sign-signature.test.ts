import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { digestOf } from '../src/sign/canonical.ts';
import { signBody, verifySigned, withSignature } from '../src/sign/signature.ts';

const key = Keypair.random();
const report = { app: 'Acme', struck: 13, refused: 1, results: [{ id: 'sep1.toml', verdict: 'struck' }] };
const at = new Date('2026-12-18T06:00:00.000Z');

describe('signatures', () => {
  it('signs the report and checks it, after a trip through a file', () => {
    const signed = withSignature(report, key, at);
    expect(signed.signature).toMatchObject({
      scheme: 'prova-ed25519-v1',
      signer: key.publicKey(),
      digest: digestOf(report),
      signedAt: '2026-12-18T06:00:00.000Z',
    });
    const read = JSON.parse(JSON.stringify(signed, null, 2)) as unknown;
    expect(verifySigned(read)).toEqual({
      ok: true,
      signer: key.publicKey(),
      digest: digestOf(report),
      signedAt: '2026-12-18T06:00:00.000Z',
    });
    expect(verifySigned(read, { signer: key.publicKey() }).ok).toBe(true);
  });

  it('covers neither itself nor a stamp added later', () => {
    const signed = { ...withSignature(report, key), stamp: { txHash: 'abc' } };
    expect(verifySigned(signed).ok).toBe(true);
  });

  it('says when a verdict was changed', () => {
    const signed = withSignature(report, key);
    const edited = { ...signed, refused: 0, struck: 14 };
    expect(verifySigned(edited)).toMatchObject({ ok: false, problem: 'changed', signer: key.publicKey() });
  });

  it('says when the signature isn’t the signer’s', () => {
    const other = Keypair.random();
    const signed = withSignature(report, key);
    // Someone else's signature over the same digest, claimed as this key's.
    const forged = { ...signed, signature: { ...signed.signature, value: signBody(report, other).value } };
    expect(verifySigned(forged)).toMatchObject({ ok: false, problem: 'forged' });
    // A real signature, by a key nobody expected.
    expect(verifySigned(withSignature(report, other), { signer: key.publicKey() })).toMatchObject({
      ok: false,
      problem: 'other-signer',
    });
  });

  it('says when there is nothing to check', () => {
    expect(verifySigned(report)).toMatchObject({ ok: false, problem: 'unsigned' });
    expect(verifySigned({ ...report, signature: { scheme: 'rsa' } })).toMatchObject({ problem: 'malformed' });
    expect(verifySigned([])).toMatchObject({ problem: 'malformed' });
    const signed = withSignature(report, key);
    expect(verifySigned({ ...signed, signature: { ...signed.signature, value: '!!' } })).toMatchObject({
      problem: 'forged',
    });
  });
});
