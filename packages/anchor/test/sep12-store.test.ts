import { describe, expect, it } from 'vitest';
import { MemoryCustomerStore } from '../src/sep12/store.ts';

const who = { account: 'GA', memo: null, type: 'sep31-sender' };

describe('MemoryCustomerStore', () => {
  it('creates a customer once per account, memo and type', () => {
    const store = new MemoryCustomerStore();
    const a = store.create(who, 1);
    expect(store.create(who, 2)).toBe(a);
    expect(store.get(a.id)).toBe(a);
    expect(store.find('GA', null, 'sep31-sender')).toBe(a);
    expect(a).toMatchObject({ fields: {}, completeAt: null, createdAt: 1 });
  });

  it('keeps types and memos apart', () => {
    const store = new MemoryCustomerStore();
    const sender = store.create(who, 1);
    const receiver = store.create({ ...who, type: 'sep31-receiver' }, 1);
    const shared = store.create({ ...who, memo: '7' }, 1);
    expect(new Set([sender.id, receiver.id, shared.id]).size).toBe(3);
    expect(store.find('GA', '7', 'sep31-receiver')).toBeUndefined();
  });

  it('deletes every type for an account and memo, and nothing else', () => {
    const store = new MemoryCustomerStore();
    store.create(who, 1);
    store.create({ ...who, type: 'sep31-receiver' }, 1);
    const shared = store.create({ ...who, memo: '7' }, 1);
    expect(store.delete('GA', null)).toBe(2);
    expect(store.list()).toEqual([shared]);
    expect(store.delete('GA', null)).toBe(0);
  });

  it('clears', () => {
    const store = new MemoryCustomerStore();
    store.create(who, 1);
    store.clear();
    expect(store.list()).toEqual([]);
    expect(store.find('GA', null, 'sep31-sender')).toBeUndefined();
  });
});
