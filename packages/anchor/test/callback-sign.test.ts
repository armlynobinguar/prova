import { Keypair } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { signCallback, verifyCallback } from '../src/callbacks/sign.ts';

const anchor = Keypair.random();
const url = 'https://wallet.example/hooks/sep31?x=1';
const body = JSON.stringify({ transaction: { id: 'tx-1', status: 'completed' } });

describe('callback signatures', () => {
  it('signs timestamp, host and body with the signing key', () => {
    const header = signCallback(anchor.secret(), url, body, 1_700_000_000);
    expect(header).toMatch(/^t=1700000000, s=[A-Za-z0-9+/]+=*$/);
    const s = header.split('s=')[1]!;
    const payload = Buffer.from(`1700000000.wallet.example.${body}`);
    expect(anchor.verify(payload, Buffer.from(s, 'base64'))).toBe(true);
  });

  it('verifies a fresh, untouched callback', () => {
    const header = signCallback(anchor.secret(), url, body, 1_000);
    expect(verifyCallback(header, anchor.publicKey(), url, body, 1_030)).toEqual({
      ok: true,
      timestamp: 1_000,
    });
  });

  it('refuses a changed body, another host, another key or an old timestamp', () => {
    const header = signCallback(anchor.secret(), url, body, 1_000);
    expect(
      verifyCallback(header, anchor.publicKey(), url, body.replace('completed', 'error'), 1_000).ok,
    ).toBe(false);
    expect(verifyCallback(header, anchor.publicKey(), 'https://evil.example/hooks', body, 1_000).ok).toBe(
      false,
    );
    expect(verifyCallback(header, Keypair.random().publicKey(), url, body, 1_000).ok).toBe(false);
    expect(verifyCallback(header, anchor.publicKey(), url, body, 2_000)).toMatchObject({
      ok: false,
      error: /seconds old/,
    });
  });

  it('refuses a malformed header', () => {
    expect(verifyCallback('nonsense', anchor.publicKey(), url, body, 0).ok).toBe(false);
    expect(verifyCallback('t=1, s=!!!', anchor.publicKey(), url, body, 1).ok).toBe(false);
  });
});
