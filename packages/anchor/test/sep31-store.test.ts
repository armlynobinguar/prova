import { describe, expect, it } from 'vitest';
import { MemoryTransactionStore } from '../src/sep31/store.ts';
import { makeTransaction } from './sep31-fixtures.ts';

describe('MemoryTransactionStore', () => {
  it('finds transactions by id and by memo', () => {
    const store = new MemoryTransactionStore();
    const tx = makeTransaction({ id: 'a', stellarMemo: '7' });
    store.save(tx);
    expect(store.get('a')).toBe(tx);
    expect(store.findByMemo('7')).toBe(tx);
    expect(store.findByMemo('8')).toBeUndefined();
  });

  it('lists oldest first and clears', () => {
    const store = new MemoryTransactionStore();
    store.save(makeTransaction({ id: 'a', stellarMemo: '1' }));
    store.save(makeTransaction({ id: 'b', stellarMemo: '2' }));
    expect(store.list().map((t) => t.id)).toEqual(['a', 'b']);
    store.clear();
    expect(store.list()).toEqual([]);
    expect(store.findByMemo('1')).toBeUndefined();
  });
});
