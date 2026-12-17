import { describe, expect, it } from 'vitest';
import { draftOf, requestById } from '../../src/bench/collection.ts';
import {
  History,
  MAX_ANSWER,
  MAX_CHARS,
  MAX_ENTRIES,
  MAX_SAVED,
  type Entry,
} from '../../src/bench/history.ts';
import { memoryStore, world } from './world.ts';

const entry = (id: string, over: Partial<Entry> = {}): Entry => ({
  id,
  at: 1,
  requestId: null,
  title: 't',
  method: 'GET',
  url: 'https://a.test/x',
  headers: [],
  body: null,
  status: 200,
  error: null,
  ms: 1,
  size: 2,
  answerHeaders: [],
  answer: '{}',
  checks: [{ id: 'x', ok: true, text: 'Fine', ref: 'SEP-1' }],
  scenario: null,
  guided: false,
  ...over,
});
const saved = (store: ReturnType<typeof memoryStore>) => [...store.all.values()].join();

describe('History', () => {
  it('keeps the newest first, and no more than its limit', () => {
    const h = new History(null);
    for (let i = 0; i < MAX_ENTRIES + 5; i++) h.add(entry(`e${i}`));
    expect(h.entries).toHaveLength(MAX_ENTRIES);
    expect(h.entries[0]!.id).toBe(`e${MAX_ENTRIES + 4}`);
  });

  it('is there after a reload, edits included', () => {
    const store = memoryStore();
    const h = new History(store);
    h.add(entry('a', { requestId: 'toml' }));
    h.keepDraft('quote', { ...draftOf(requestById('quote')!), body: '{}' });
    const again = new History(store);
    expect(again.entries).toEqual(h.entries);
    expect(again.lastOf('toml')!.id).toBe('a');
    expect(again.draft('quote')!.body).toBe('{}');
  });

  it('leaves nothing behind once cleared', () => {
    const store = memoryStore();
    const h = new History(store);
    h.add(entry('a'));
    h.keepDraft('quote', draftOf(requestById('quote')!));
    h.clear();
    expect(h.draft('quote')).toBeDefined();
    h.keepDraft('quote', null);
    expect(store.all.size).toBe(0);
  });

  it('saves less than it shows: fewer, shorter, under a total', () => {
    const store = memoryStore();
    const h = new History(store);
    for (let i = 0; i < MAX_SAVED + 5; i++) h.add(entry(`e${i}`, { answer: 'é"\\'.repeat(MAX_ANSWER) }));
    expect(h.entries[0]!.answer.length).toBe(MAX_ANSWER * 3);
    expect(saved(store).length).toBeLessThanOrEqual(MAX_CHARS);
    const again = new History(store);
    expect(again.entries.length).toBeGreaterThan(0);
    expect(again.entries.length).toBeLessThanOrEqual(MAX_SAVED);
    expect(again.entries[0]).toMatchObject({ id: `e${MAX_SAVED + 4}`, cut: true });
  });

  it('saves no token, signed challenge or secret key', async () => {
    const store = memoryStore();
    const w = world({ store });
    await w.guided.runAll();
    const secret = `S${'A'.repeat(55)}`;
    const draft = { ...draftOf(requestById('sender')!), body: `{"oops":"${secret}"}` };
    w.bench.history.keepDraft('sender', draft);
    const text = saved(store);
    expect(text).toContain('/sep31/transactions');
    expect(text).not.toContain(w.guided.session.token!);
    expect(text).not.toContain(w.bench.vars.value('signed_challenge'));
    expect(text).not.toMatch(/eyJ[\w-]+\.[\w-]+\.[\w-]{10}/);
    expect(text).not.toContain(secret);
  });

  it.each(['null', '{', '[]', '{"entries":[{}],"drafts":{"a":1}}', '{"entries":1,"drafts":{}}'])(
    'starts empty over something it didn’t write: %s',
    (text) => {
      const h = new History(memoryStore({ 'prova.playground.v1': text }));
      expect(h.entries).toEqual([]);
      expect(h.draft('a')).toBeUndefined();
    },
  );

  it('works with no storage, or one that is full', () => {
    const full = {
      ...memoryStore(),
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    for (const store of [null, full]) {
      const h = new History(store);
      h.add(entry('a'));
      expect(h.entries).toHaveLength(1);
    }
  });
});
