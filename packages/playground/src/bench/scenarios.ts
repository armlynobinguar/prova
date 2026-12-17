import type { FetchLike } from '../flow/exchange.ts';

export interface ScenarioInfo {
  id: string;
  group: string;
  name: string;
  /** What Prova does, e.g. "answers REJECTED for every complete customer". */
  does: string;
  /** What a good app does about it. */
  expect: string;
}

export interface ScenarioState {
  list: ScenarioInfo[];
  /** The one running, with the steps of it that have fired. */
  active: { id: string; fired: string[] } | null;
  /** Why the anchor's scenarios can't be read or changed. */
  problem: string | null;
}

/**
 * The anchor's scenarios: every way it can fail, one at a time. These calls go
 * to Prova's own API, not to a SEP, so they stay out of the history.
 */
export class Scenarios {
  state: ScenarioState = { list: [], active: null, problem: null };
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly send: FetchLike,
    private readonly origin: string,
  ) {}

  onChange(fn: () => void): void {
    this.listeners.add(fn);
  }

  get running(): ScenarioInfo | null {
    return this.state.list.find((s) => s.id === this.state.active?.id) ?? null;
  }

  refresh(): Promise<void> {
    return this.ask(async () => {
      const { scenarios, active } = (await this.call('GET', '')) as {
        scenarios: ScenarioInfo[];
        active: ScenarioState['active'];
      };
      return { list: scenarios, active };
    });
  }

  /** Starts one, in place of any other. Null puts the anchor back to normal. */
  choose(id: string | null): Promise<void> {
    return this.ask(async () => {
      if (id === null) {
        await this.call('DELETE', '/active');
        return { active: null };
      }
      const { active } = (await this.call('POST', `/${encodeURIComponent(id)}/start`)) as {
        active: ScenarioState['active'];
      };
      return { active };
    });
  }

  private async call(method: string, path: string): Promise<unknown> {
    const res = await this.send(`${this.origin}/_prova/scenarios${path}`, { method });
    if (!res.ok) throw new Error(`The anchor answered ${res.status}`);
    return res.status === 204 ? null : res.json();
  }

  private async ask(what: () => Promise<Partial<ScenarioState>>): Promise<void> {
    try {
      this.state = { ...this.state, problem: null, ...(await what()) };
    } catch (e) {
      this.state = { ...this.state, problem: e instanceof Error ? e.message : String(e) };
    }
    for (const fn of this.listeners) fn();
  }
}
