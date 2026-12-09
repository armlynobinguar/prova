import { Account, Keypair, MuxedAccount } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { parseSubject } from '../src/auth/subject.ts';
import { resolveCustomer, resolveWho } from '../src/sep12/identity.ts';
import { MemoryCustomerStore } from '../src/sep12/store.ts';

const g = Keypair.random().publicKey();
const plain = parseSubject(g)!;
const withMemo = parseSubject(`${g}:42`)!;

describe('resolveWho', () => {
  it('defaults to the token account and the sep31-sender type', () => {
    expect(resolveWho(plain, {})).toEqual({
      ok: true,
      who: { account: g, memo: null, type: 'sep31-sender' },
    });
  });

  it('takes the memo from the token', () => {
    expect(resolveWho(withMemo, { type: 'sep31-receiver' })).toMatchObject({
      who: { memo: '42', type: 'sep31-receiver' },
    });
  });

  it('takes a muxed token as its base account and ID', () => {
    const m = new MuxedAccount(new Account(g, '0'), '9').accountId();
    expect(resolveWho(parseSubject(m)!, { account: m })).toMatchObject({ who: { account: g, memo: '9' } });
  });

  it('lets a token without a memo name any memo', () => {
    expect(resolveWho(plain, { memo: '7', memo_type: 'id' })).toMatchObject({ who: { memo: '7' } });
  });

  it('refuses another account or another memo with 403', () => {
    expect(resolveWho(plain, { account: Keypair.random().publicKey() })).toMatchObject({ status: 403 });
    expect(resolveWho(withMemo, { memo: '43' })).toMatchObject({ status: 403 });
  });

  it('refuses bad memos, types and a transaction_id without a type with 400', () => {
    expect(resolveWho(plain, { memo: 'abc' })).toMatchObject({ status: 400 });
    expect(resolveWho(plain, { memo: '1', memo_type: 'text' })).toMatchObject({ status: 400 });
    expect(resolveWho(plain, { type: 'sep6' })).toMatchObject({
      status: 400,
      error: 'type must be one of sep31-sender, sep31-receiver',
    });
    expect(resolveWho(plain, { transaction_id: 't1' })).toMatchObject({ status: 400 });
  });
});

describe('resolveCustomer', () => {
  it('finds a customer by id only for its own account and memo', () => {
    const store = new MemoryCustomerStore();
    const mine = store.create({ account: g, memo: '42', type: 'sep31-sender' }, 0);
    expect(resolveCustomer(store, withMemo, { id: mine.id })).toMatchObject({ ok: true, customer: mine });
    expect(resolveCustomer(store, plain, { id: mine.id })).toMatchObject({ ok: true, customer: mine });
    expect(resolveCustomer(store, parseSubject(`${g}:41`)!, { id: mine.id })).toMatchObject({ status: 404 });
    const other = parseSubject(Keypair.random().publicKey())!;
    expect(resolveCustomer(store, other, { id: mine.id })).toMatchObject({ status: 404 });
    expect(resolveCustomer(store, plain, { id: 'nope' })).toMatchObject({ status: 404 });
  });
});
