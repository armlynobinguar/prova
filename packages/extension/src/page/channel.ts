import { readConfig, IDLE_CONFIG, type PageConfig } from '../shared/config.ts';
import type { SepCall } from '@prova/checks/call';

/** Events between the page's world and the extension's. Details are JSON text: objects don't cross worlds. */
export const TO_EXTENSION = 'prova:to-extension';
export const TO_PAGE = 'prova:to-page';

export type PageMessage = { type: 'hello' } | { type: 'call'; call: SepCall };

/** How long a stellar.toml request waits for the first config before going out unrouted. */
export const CONFIG_TIMEOUT_MS = 400;

/** The page's end of the channel: asks for its config once, keeps it current, and reports calls. */
export class PageChannel {
  config: PageConfig = IDLE_CONFIG;
  /** Settles on the first config, or after a short wait so a page never hangs on the extension. */
  readonly ready: Promise<void>;
  /** Whether `ready` has settled, for code that can't wait. */
  settled = false;

  constructor(
    private readonly target: EventTarget,
    timeoutMs: number = CONFIG_TIMEOUT_MS,
  ) {
    this.ready = new Promise((resolve) => {
      const settle = () => {
        this.settled = true;
        resolve();
      };
      target.addEventListener(TO_PAGE, (e) => {
        const config = parse((e as CustomEvent<unknown>).detail, readConfig);
        if (!config) return;
        this.config = config;
        settle();
      });
      setTimeout(settle, timeoutMs);
    });
    this.post({ type: 'hello' });
  }

  send(call: SepCall): void {
    if (this.config.record) this.post({ type: 'call', call });
  }

  private post(message: PageMessage): void {
    this.target.dispatchEvent(new CustomEvent(TO_EXTENSION, { detail: JSON.stringify(message) }));
  }
}

/** Parses an event's JSON detail with `read`, or null when it is anything else. */
export function parse<T>(detail: unknown, read: (value: unknown) => T | null): T | null {
  if (typeof detail !== 'string') return null;
  try {
    return read(JSON.parse(detail));
  } catch {
    return null;
  }
}
