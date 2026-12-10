import { login } from './auth.ts';
import { register } from './customers.ts';
import { discover } from './discover.ts';
import type { RecordingClient } from './exchange.ts';
import { pay } from './pay.ts';
import { quote } from './quote.ts';
import { failed, type StepResult } from './result.ts';
import { newSession, type Options, type Session } from './session.ts';
import { STEPS, type StepId } from './steps.ts';
import { openTransfer } from './transfer.ts';
import { watch, type WatchOptions } from './watch.ts';

export type StepState = 'idle' | 'running' | 'done' | 'skipped' | 'failed';

export interface StepStatus {
  state: StepState;
  result: StepResult | null;
}

type Listener = () => void;

/**
 * Runs the walkthrough one step at a time, in order. A step can run again
 * (to retry after a change), which resets every step after it, as their
 * results depended on it.
 */
export class Playground {
  session: Session;
  readonly status: Record<StepId, StepStatus>;
  private listeners = new Set<Listener>();
  private busy = false;

  constructor(
    readonly client: RecordingClient,
    options: Partial<Options> = {},
    private readonly watchOptions: WatchOptions = {},
  ) {
    this.session = newSession(options);
    this.status = Object.fromEntries(STEPS.map((s) => [s.id, { state: 'idle', result: null }])) as Record<
      StepId,
      StepStatus
    >;
  }

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  get running(): boolean {
    return this.busy;
  }

  /** The first step that hasn't finished, or null when all have. */
  nextStep(): StepId | null {
    return STEPS.find((s) => !['done', 'skipped'].includes(this.status[s.id].state))?.id ?? null;
  }

  /** Whether every step before `id` has finished, so it can run now. */
  canRun(id: StepId): boolean {
    const i = STEPS.findIndex((s) => s.id === id);
    return (
      !this.busy && STEPS.slice(0, i).every((s) => ['done', 'skipped'].includes(this.status[s.id].state))
    );
  }

  async run(id: StepId): Promise<StepResult> {
    if (!this.canRun(id))
      return failed(this.busy ? 'A step is already running' : 'Run the steps before this one first');
    this.busy = true;
    const i = STEPS.findIndex((s) => s.id === id);
    for (const later of STEPS.slice(i)) this.status[later.id] = { state: 'idle', result: null };
    this.status[id] = { state: 'running', result: null };
    this.emit();
    let result: StepResult;
    try {
      result = await this.perform(id);
    } catch (err) {
      result = failed(
        `The request failed: ${err instanceof Error ? err.message : String(err)}`,
        'Is the anchor still running?',
      );
    }
    this.status[id] = { state: result.ok ? (result.skipped ? 'skipped' : 'done') : 'failed', result };
    this.busy = false;
    this.emit();
    return result;
  }

  /** Runs every remaining step, stopping at the first that fails. */
  async runAll(): Promise<boolean> {
    for (let next = this.nextStep(); next; next = this.nextStep()) {
      const result = await this.run(next);
      if (!result.ok) return false;
    }
    return true;
  }

  /** Starts over with a new test keypair and, optionally, new options. Keeps the exchange log only if asked. */
  reset(options: Partial<Options> = this.session.options, keepLog = false): void {
    if (this.busy) return;
    this.session = newSession(options);
    for (const s of STEPS) this.status[s.id] = { state: 'idle', result: null };
    if (!keepLog) this.client.clear();
    this.emit();
  }

  private perform(id: StepId): Promise<StepResult> {
    const { session, client } = this;
    switch (id) {
      case 'toml':
        return discover(session, client);
      case 'auth':
        return login(session, client);
      case 'sender':
        return register(session, client, 'sender');
      case 'receiver':
        return register(session, client, 'receiver');
      case 'quote':
        return quote(session, client);
      case 'transfer':
        return openTransfer(session, client);
      case 'pay':
        return pay(session, client);
      case 'watch':
        return watch(session, client, this.watchOptions);
    }
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }
}
