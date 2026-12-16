import { readTomlTop } from '@prova/playground/toml';
import { readLog, type Log } from '../log/rows.ts';
import type { SepCall } from '../shared/call.ts';
import { endpointsOf, type Endpoints } from '../shared/sep.ts';

/** What is kept for a tab. Lives in session storage: memory only, gone when the browser closes. */
export interface TabState {
  calls: SepCall[];
  recording: boolean;
  routed: boolean;
}

/** The slice of chrome.storage.session this needs, so tests can use a Map. */
export interface Storage {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
}

/** A tab keeps this many calls; older ones make room. */
export const MAX_CALLS = 250;

const keyOf = (tabId: number) => `tab:${tabId}`;
const fresh = (): TabState => ({ calls: [], recording: true, routed: false });

/**
 * Each tab's calls and switches. The service worker can stop between any two
 * events, so everything is written through, and changes wait their turn: two
 * calls arriving together must not overwrite each other.
 */
export class Tabs {
  private queue: Promise<unknown> = Promise.resolve();
  private logs = new Map<number, { key: string; log: Log }>();

  constructor(
    private readonly storage: Storage,
    private readonly maxCalls = MAX_CALLS,
  ) {}

  async read(tabId: number): Promise<TabState> {
    const key = keyOf(tabId);
    return ((await this.storage.get(key))[key] as TabState | undefined) ?? fresh();
  }

  /** The judged log. Checking signatures takes a moment, so it is redone only when the calls change. */
  async log(tabId: number): Promise<Log> {
    const { calls } = await this.read(tabId);
    const key = `${calls.length} ${calls.at(-1)?.id}`;
    const kept = this.logs.get(tabId);
    if (kept?.key === key) return kept.log;
    const log = readLog(calls);
    this.logs.set(tabId, { key, log });
    return log;
  }

  /** Adds a call, unless the tab is paused. Says whether it was kept. */
  async add(tabId: number, call: SepCall): Promise<boolean> {
    let kept = false;
    await this.change(tabId, (tab) => {
      if (!tab.recording || tab.calls.some((c) => c.id === call.id)) return;
      tab.calls = [...tab.calls, call].slice(-this.maxCalls);
      kept = true;
    });
    return kept;
  }

  clear(tabId: number): Promise<void> {
    return this.change(tabId, (tab) => void (tab.calls = []));
  }

  setRecording(tabId: number, on: boolean): Promise<void> {
    return this.change(tabId, (tab) => void (tab.recording = on));
  }

  setRouted(tabId: number, on: boolean): Promise<void> {
    return this.change(tabId, (tab) => void (tab.routed = on));
  }

  forget(tabId: number): Promise<void> {
    this.logs.delete(tabId);
    return this.turn(() => this.storage.remove(keyOf(tabId)));
  }

  private change(tabId: number, edit: (tab: TabState) => void): Promise<void> {
    return this.turn(async () => {
      const tab = await this.read(tabId);
      edit(tab);
      await this.save(tabId, tab);
    });
  }

  /** Session storage holds about 10 MB for all tabs: when it is full, the older half of this log goes. */
  private async save(tabId: number, tab: TabState): Promise<void> {
    try {
      await this.storage.set({ [keyOf(tabId)]: tab });
    } catch (err) {
      if (tab.calls.length < 2) throw err;
      await this.save(tabId, { ...tab, calls: tab.calls.slice(Math.ceil(tab.calls.length / 2)) });
    }
  }

  private turn<T>(job: () => Promise<T>): Promise<T> {
    const done = this.queue.then(job);
    this.queue = done.catch(() => {});
    return done;
  }
}

/** The endpoints every stellar.toml in a log named, newest first, for a page that reloads. */
export function endpointsIn(calls: readonly SepCall[]): Endpoints[] {
  const found = new Map<string, Endpoints>();
  for (const call of calls) {
    if (call.route !== 'toml' || call.status !== 200 || typeof call.responseBody !== 'string') continue;
    found.delete(call.url);
    found.set(call.url, endpointsOf(readTomlTop(call.responseBody)));
  }
  return [...found.values()].reverse();
}
