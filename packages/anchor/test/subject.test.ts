import { Account, Keypair, MuxedAccount } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { parseSubject, sameAccount } from '../src/auth/subject.ts';

const g = Keypair.random().publicKey();

describe('parseSubject', () => {
  it('reads a plain account', () => {
    expect(parseSubject(g)).toEqual({ sub: g, account: g, memo: null, muxed: null });
  });

  it('reads an account with an ID memo', () => {
    expect(parseSubject(`${g}:42`)).toMatchObject({ account: g, memo: '42', muxed: null });
  });

  it('reads a muxed account as its base account and ID', () => {
    const m = new MuxedAccount(new Account(g, '0'), '9').accountId();
    expect(parseSubject(m)).toEqual({ sub: m, account: g, memo: '9', muxed: m });
  });

  it('refuses anything else', () => {
    expect(parseSubject('nope')).toBeNull();
    expect(parseSubject(`${g}:memo`)).toBeNull();
    expect(parseSubject(`${g}:1:2`)).toBeNull();
  });
});

describe('sameAccount', () => {
  it('matches the G address, and the M address of a muxed token', () => {
    const m = new MuxedAccount(new Account(g, '0'), '9').accountId();
    const subject = parseSubject(m)!;
    expect(sameAccount(subject, g)).toBe(true);
    expect(sameAccount(subject, m)).toBe(true);
    expect(sameAccount(subject, Keypair.random().publicKey())).toBe(false);
  });
});
