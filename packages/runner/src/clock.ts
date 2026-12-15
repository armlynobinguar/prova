/**
 * The time a run sees. Apps wait with `sleep`, and the runner jumps the clock
 * forward instead of really waiting, so a scenario that needs a token to expire
 * after 60 s, or an outage to last 30 s, runs in milliseconds.
 */
export class VirtualClock {
  private ms: number;
  private readonly listeners = new Set<(now: number) => void>();

  constructor(start = Date.UTC(2026, 0, 1)) {
    this.ms = start;
  }

  /** Milliseconds since epoch, as the anchor and the app see them. */
  readonly now = (): number => this.ms;

  /** Moves time forward and tells every listener, e.g. the scenario engine's timers. */
  advance(ms: number): void {
    if (!(ms > 0)) return;
    this.ms += ms;
    for (const listener of this.listeners) listener(this.ms);
  }

  /** What an app calls instead of setTimeout: time passes at once, then other work gets a turn. */
  readonly sleep = async (ms: number): Promise<void> => {
    this.advance(ms);
    await new Promise<void>((resolve) => setImmediate(resolve));
  };

  /** Calls `listener` each time the clock moves. Returns an unsubscribe. */
  onAdvance(listener: (now: number) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
