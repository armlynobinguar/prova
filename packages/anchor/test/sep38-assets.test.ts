import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { parseAsset } from '../src/sep38/assets.ts';

const issuer = Keypair.random().publicKey();

describe('parseAsset', () => {
  it('reads Stellar assets, native XLM and fiat', () => {
    expect(parseAsset(`stellar:USDC:${issuer}`)).toEqual({
      ok: true,
      asset: { scheme: 'stellar', code: 'USDC', issuer, id: `stellar:USDC:${issuer}` },
    });
    expect(parseAsset('stellar:native')).toMatchObject({ ok: true, asset: { issuer: null } });
    expect(parseAsset('iso4217:PHP')).toMatchObject({ ok: true, asset: { scheme: 'iso4217', code: 'PHP' } });
  });

  it('refuses malformed identifiers', () => {
    for (const bad of [
      'USDC',
      'stellar:USDC',
      `stellar:USDC:GNOPE`,
      'iso4217:php',
      'iso4217:US',
      'erc20:USDC',
      '',
    ]) {
      expect(parseAsset(bad).ok, bad).toBe(false);
    }
  });
});
