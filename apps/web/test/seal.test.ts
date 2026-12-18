import { describe, expect, it } from 'vitest';
import { sealView, shortAccount } from '../src/model/seal.ts';

const signer = `GABC${'D'.repeat(48)}WXYZ`;

describe('sealView', () => {
  it('names the signer of a signed run', () => {
    expect(shortAccount(signer)).toBe('GABC…WXYZ');
    expect(sealView({ state: 'signed', signer, message: '' })).toMatchObject({
      label: 'Signed · GABC…WXYZ',
      tone: 'ok',
      broken: false,
    });
  });

  it('says when a signed run was stamped', () => {
    const stamp = { txHash: 'ab', ledger: 7, explorer: 'https://x' };
    expect(sealView({ state: 'signed', signer, message: '', stamp })).toMatchObject({
      label: 'Signed · GABC…WXYZ',
      detail: expect.stringContaining('Stamped on testnet in ledger 7.'),
    });
  });

  it('warns about a run changed after signing, or a bad signature', () => {
    expect(sealView({ state: 'changed', signer, message: '' })).toMatchObject({ tone: 'bad', broken: true });
    expect(sealView({ state: 'forged', signer, message: `The signature isn’t ${signer}’s` }).detail).toBe(
      `The signature isn’t ${signer}’s: its verdicts can’t be trusted.`,
    );
  });

  it('calls a run with no seal unsigned, without alarm', () => {
    expect(sealView(undefined)).toMatchObject({ label: 'Unsigned', tone: 'dim', broken: false });
  });
});
