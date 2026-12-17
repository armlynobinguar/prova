import type { DashboardStatus, Job, RunList } from '@prova/runner/dashboard';
import type { StoredRun } from '@prova/runner/runs';

/** What the dashboard reads and the one thing it can ask for. */
export interface Data {
  status(): Promise<DashboardStatus>;
  runs(): Promise<RunList>;
  /** Null when there is no such run. */
  run(id: string): Promise<StoredRun | null>;
  start(only: string[] | null): Promise<Job>;
  /** Links to a run's report as a page and as JSON. */
  report(id: string): { html: string; json: string };
}

/** The server answered, and the answer was no. */
export class Refusal extends Error {}

/**
 * Reads from `base`, e.g. `/data/`. `prova dashboard` answers there live, and
 * on useprova.dev the same paths are plain files.
 */
export function dataAt(base: string, ask: typeof fetch = (input, init) => fetch(input, init)): Data {
  const read = async <T>(path: string): Promise<T> => {
    const res = await ask(base + path);
    if (!res.ok) throw new Refusal(await reason(res));
    return (await res.json()) as T;
  };
  const file = (id: string, kind: string) => `${base}runs/${encodeURIComponent(id)}.${kind}`;
  return {
    status: () => read('status.json'),
    runs: () => read('runs.json'),
    async run(id) {
      const res = await ask(file(id, 'json'));
      if (res.status === 404) return null;
      if (!res.ok) throw new Refusal(await reason(res));
      return (await res.json()) as StoredRun;
    },
    async start(only) {
      const res = await ask(`${base}runs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(only ? { only } : {}),
      });
      if (!res.ok) throw new Refusal(await reason(res));
      return (await res.json()) as Job;
    },
    report: (id) => ({ html: file(id, 'html'), json: file(id, 'json') }),
  };
}

async function reason(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
  return typeof body?.error === 'string' ? body.error : `The dashboard answered ${res.status}`;
}
