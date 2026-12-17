import type { Check } from '@prova/checks';
import { redact } from '@prova/checks/token';
import type { Draft, Pair } from './collection.ts';

/** One request that was sent, and what came back. */
export interface Entry {
  id: string;
  /** Milliseconds since epoch. */
  at: number;
  /** The collection's request it was made from, if any. */
  requestId: string | null;
  title: string;
  method: string;
  url: string;
  /** As sent, but with a token or a signed challenge back as {{token}} or {{signed_challenge}}. */
  headers: [string, string][];
  body: string | null;
  /** HTTP status, or 0 when no answer came. */
  status: number;
  /** Why no answer came. */
  error: string | null;
  ms: number;
  /** Bytes in the answer's body. */
  size: number;
  answerHeaders: [string, string][];
  answer: string;
  /** Judged when the answer came, by what had been sent before it. Null when no SEP has rules for it. */
  checks: Check[] | null;
  /** The scenario the anchor was running, and what a good app does about it. */
  scenario: { name: string; expect: string } | null;
  /** Sent by the guided run, not by hand. */
  guided: boolean;
  /** The answer was too long to keep whole. */
  cut?: boolean;
}

export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const KEY = 'prova.playground.v1';
/** Kept while the page is open. */
export const MAX_ENTRIES = 100;
/** Kept for a reload: fewer, shorter, and never more than this many characters in all. */
export const MAX_SAVED = 40;
export const MAX_ANSWER = 8_000;
export const MAX_CHARS = 250_000;

interface Saved {
  entries: Entry[];
  drafts: Record<string, Draft>;
}

/**
 * What was sent, newest first, and the edits to the collection's requests.
 * Both survive a reload but not the tab: they live in sessionStorage, without
 * tokens, signed challenges or secret keys.
 */
export class History {
  private list: Entry[] = [];
  private drafts = new Map<string, Draft>();

  constructor(private readonly store: Store | null) {
    const saved = read(store);
    this.list = saved.entries;
    this.drafts = new Map(Object.entries(saved.drafts));
  }

  get entries(): readonly Entry[] {
    return this.list;
  }

  find(id: string | null): Entry | undefined {
    return this.list.find((e) => e.id === id);
  }

  /** The last time one of the collection's requests was sent. */
  lastOf(requestId: string): Entry | undefined {
    return this.list.find((e) => e.requestId === requestId);
  }

  add(entry: Entry): void {
    this.list = [entry, ...this.list].slice(0, MAX_ENTRIES);
    this.save();
  }

  draft(requestId: string): Draft | undefined {
    return this.drafts.get(requestId);
  }

  /** Keeps an edit to one of the collection's requests, or forgets it. */
  keepDraft(requestId: string, draft: Draft | null): void {
    if (draft) this.drafts.set(requestId, draft);
    else this.drafts.delete(requestId);
    this.save();
  }

  /** Forgets what was sent. Edits stay. */
  clear(): void {
    this.list = [];
    this.save();
  }

  private save(): void {
    if (!this.store) return;
    const entries = this.list.slice(0, MAX_SAVED).map(toSave);
    const drafts = redact(Object.fromEntries(this.drafts)) as Saved['drafts'];
    try {
      if (entries.length === 0 && this.drafts.size === 0) return this.store.removeItem(KEY);
      let text = JSON.stringify({ entries, drafts });
      while (text.length > MAX_CHARS && entries.length > 0) {
        entries.length = Math.floor(entries.length / 2);
        text = JSON.stringify({ entries, drafts });
      }
      this.store.setItem(KEY, text);
    } catch {
      // Storage can be full or switched off. The page works the same without it.
    }
  }
}

function toSave(e: Entry): Entry {
  const cut = e.answer.length > MAX_ANSWER;
  const safe = redact({ ...e, answer: cut ? e.answer.slice(0, MAX_ANSWER) : e.answer }) as Entry;
  return cut ? { ...safe, cut } : safe;
}

const isText = (v: unknown): v is string => typeof v === 'string';
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isPairs = (v: unknown): v is Pair[] =>
  Array.isArray(v) && v.every((p) => isRecord(p) && isText(p.name) && isText(p.value));
const isRows = (v: unknown): v is [string, string][] =>
  Array.isArray(v) && v.every((r) => Array.isArray(r) && r.length === 2 && r.every(isText));

function isDraft(v: unknown): v is Draft {
  return (
    isRecord(v) &&
    isText(v.method) &&
    isText(v.url) &&
    isPairs(v.params) &&
    isPairs(v.headers) &&
    isText(v.body)
  );
}

function isEntry(v: unknown): v is Entry {
  return (
    isRecord(v) &&
    [v.id, v.title, v.method, v.url, v.answer].every(isText) &&
    [v.at, v.status, v.ms, v.size].every(Number.isFinite) &&
    [v.requestId, v.body, v.error].every((x) => x === null || isText(x)) &&
    isRows(v.headers) &&
    isRows(v.answerHeaders) &&
    (v.scenario === null || (isRecord(v.scenario) && isText(v.scenario.name) && isText(v.scenario.expect))) &&
    (v.checks === null ||
      (Array.isArray(v.checks) && v.checks.every((c) => isRecord(c) && isText(c.text) && isText(c.ref))))
  );
}

/** What an earlier version of the page, or anyone with the console open, left behind may have any shape. */
function read(store: Store | null): Saved {
  const none: Saved = { entries: [], drafts: {} };
  try {
    const saved: unknown = JSON.parse(store?.getItem(KEY) ?? 'null');
    if (!isRecord(saved) || !Array.isArray(saved.entries) || !isRecord(saved.drafts)) return none;
    const drafts = Object.entries(saved.drafts).filter((d): d is [string, Draft] => isDraft(d[1]));
    return { entries: saved.entries.filter(isEntry), drafts: Object.fromEntries(drafts) };
  } catch {
    return none;
  }
}
