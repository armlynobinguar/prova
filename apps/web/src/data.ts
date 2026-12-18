import type {
  CustomScenario,
  DashboardStatus,
  Job,
  ReceiverCheck,
  RunList,
  ScenarioCatalog,
  Settings,
  SettingsView,
} from '@prova/runner/dashboard';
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
  scenarios(): Promise<ScenarioCatalog>;
  /** What's wrong with a draft, without saving it. Empty when nothing is. */
  checkScenario(draft: unknown): Promise<string[]>;
  saveScenario(scenario: { id: string }): Promise<CustomScenario>;
  deleteScenario(id: string): Promise<void>;
  settings(): Promise<SettingsView>;
  saveSettings(values: Settings): Promise<SettingsView>;
  /** The key the callback checker signs with, or null where it can't check (the sample). */
  callbackKey(): Promise<string | null>;
  checkReceiver(url: string): Promise<ReceiverCheck>;
  /** Puts a kept run's signed digest on testnet, and returns the run with its stamp. */
  stampRun(id: string): Promise<StoredRun>;
}

/** The server answered, and the answer was no. */
export class Refusal extends Error {
  constructor(
    message: string,
    /** Each thing wrong, when the server listed them. */
    readonly problems: string[] = [],
  ) {
    super(message);
  }
}

/**
 * Reads from `base`, e.g. `/data/`. `prova dashboard` answers there live, and
 * on useprova.dev the same paths are plain files.
 */
export function dataAt(base: string, ask: typeof fetch = (input, init) => fetch(input, init)): Data {
  const read = async <T>(path: string): Promise<T> => {
    const res = await ask(base + path);
    if (!res.ok) throw await refusal(res);
    return (await res.json()) as T;
  };
  const send = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const res = await ask(base + path, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    if (!res.ok) throw await refusal(res);
    return (res.status === 204 ? undefined : await res.json()) as T;
  };
  const file = (id: string, kind: string) => `${base}runs/${encodeURIComponent(id)}.${kind}`;
  return {
    status: () => read('status.json'),
    runs: () => read('runs.json'),
    async run(id) {
      const res = await ask(file(id, 'json'));
      if (res.status === 404) return null;
      if (!res.ok) throw await refusal(res);
      return (await res.json()) as StoredRun;
    },
    start: (only) => send<Job>('POST', 'runs', only ? { only } : {}),
    report: (id) => ({ html: file(id, 'html'), json: file(id, 'json') }),
    scenarios: () => read('scenarios.json'),
    checkScenario: async (draft) =>
      (await send<{ problems: string[] }>('POST', 'scenarios/check', draft)).problems,
    saveScenario: (scenario) => send('PUT', `scenarios/${encodeURIComponent(scenario.id)}`, scenario),
    deleteScenario: (id) => send('DELETE', `scenarios/${encodeURIComponent(id)}`),
    settings: () => read('settings.json'),
    saveSettings: (values) => send('PUT', 'settings', values),
    async callbackKey() {
      const res = await ask(`${base}callbacks/key.json`);
      if (res.status === 404) return null;
      if (!res.ok) throw await refusal(res);
      return ((await res.json()) as { signingKey: string }).signingKey;
    },
    checkReceiver: (url) => send('POST', 'callbacks/check', { url }),
    stampRun: (id) => send('POST', `runs/${encodeURIComponent(id)}/stamp`),
  };
}

async function refusal(res: Response): Promise<Refusal> {
  const body = (await res.json().catch(() => null)) as { error?: unknown; problems?: unknown } | null;
  const message = typeof body?.error === 'string' ? body.error : `The dashboard answered ${res.status}`;
  const problems = Array.isArray(body?.problems) ? body.problems.filter((p) => typeof p === 'string') : [];
  return new Refusal(message, problems);
}
