import { fetchPayments, type HorizonFetch } from './horizon.ts';
import type { IncomingPayment } from './incoming.ts';

export interface WatcherOptions {
  horizonUrl: string;
  account: string;
  onPayment: (p: IncomingPayment) => void;
  fetch?: HorizonFetch;
  /** Where to start. "now" skips history, so old payments never match new memos. */
  cursor?: string;
  intervalMs?: number;
  onError?: (err: unknown) => void;
}

/**
 * Polls Horizon for payments into the receiving account. Polling rather than
 * streaming keeps it simple to run anywhere and simple to test: `poll()` is
 * one round, and `start()` repeats it.
 */
export class PaymentWatcher {
  private cursor: string;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;

  constructor(private readonly o: WatcherOptions) {
    this.cursor = o.cursor ?? 'now';
  }

  get position(): string {
    return this.cursor;
  }

  /** Reads every page that is ready and hands each payment over. Returns how many it saw. */
  async poll(): Promise<number> {
    let seen = 0;
    for (;;) {
      const page = await fetchPayments(this.o.horizonUrl, this.o.account, this.cursor, this.o.fetch ?? fetch);
      for (const p of page.payments) this.o.onPayment(p);
      seen += page.payments.length;
      const moved = page.cursor !== this.cursor;
      this.cursor = page.cursor;
      // Keep reading while Horizon has more, even past pages with no payments for us.
      if (!moved) return seen;
    }
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    const loop = async () => {
      try {
        await this.poll();
      } catch (err) {
        this.o.onError?.(err);
      }
      if (this.running) this.timer = setTimeout(loop, this.o.intervalMs ?? 5000);
    };
    void loop();
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
