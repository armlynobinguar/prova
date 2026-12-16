import type { ScenarioInfo, ScenarioView } from '../shared/view.ts';

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 4000;

/** Talks to your Prova anchor's own API, under /_prova: list, start and stop scenarios. */
export class AnchorClient {
  constructor(private readonly fetch: Fetch = (input, init) => globalThis.fetch(input, init)) {}

  async scenarios(anchorUrl: string): Promise<ScenarioView> {
    return this.ask(anchorUrl, async () => {
      const res = await this.call(anchorUrl, 'GET', '/_prova/scenarios');
      const body = (await res.json()) as {
        scenarios?: ScenarioInfo[];
        active?: { id: string; name: string };
      };
      if (!Array.isArray(body.scenarios)) throw new Error('not a Prova anchor');
      return { ok: true, anchorUrl, scenarios: body.scenarios, active: body.active ?? null };
    });
  }

  /** Starts a scenario, which stops any other, and reads the list again. */
  start(anchorUrl: string, id: string): Promise<ScenarioView> {
    return this.ask(anchorUrl, async () => {
      await this.call(anchorUrl, 'POST', `/_prova/scenarios/${encodeURIComponent(id)}/start`);
      return this.scenarios(anchorUrl);
    });
  }

  stop(anchorUrl: string): Promise<ScenarioView> {
    return this.ask(anchorUrl, async () => {
      await this.call(anchorUrl, 'DELETE', '/_prova/scenarios/active');
      return this.scenarios(anchorUrl);
    });
  }

  private async call(anchorUrl: string, method: string, path: string): Promise<Response> {
    const res = await this.fetch(anchorUrl + path, { method, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(res.status === 404 ? 'not a Prova anchor' : `it answered ${res.status}`);
    return res;
  }

  private async ask(anchorUrl: string, job: () => Promise<ScenarioView>): Promise<ScenarioView> {
    try {
      return await job();
    } catch (err) {
      const why =
        err instanceof SyntaxError
          ? 'not a Prova anchor'
          : err instanceof TypeError || (err as Error).name === 'TimeoutError'
            ? 'is it running?'
            : (err as Error).message;
      return { ok: false, anchorUrl, error: `No answer from Prova at ${anchorUrl}: ${why}` };
    }
  }
}
