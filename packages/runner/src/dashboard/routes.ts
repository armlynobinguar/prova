import { Keypair } from '@stellar/stellar-sdk';
import { Hono } from 'hono';
import { toHtml } from '../report/html.ts';
import type { RunStore } from '../runs/store.ts';
import type { StoredRun } from '../runs/types.ts';
import { StampError } from '../stamp/attach.ts';
import { HorizonError } from '../stamp/horizon.ts';
import type { ReportStamp } from '../stamp/stamp.ts';
import { checkScenario } from '../setup/scenario.ts';
import { ScenarioError, type ScenarioStore } from '../setup/scenario-store.ts';
import { SettingsError, type SettingsStore } from '../setup/settings-store.ts';
import { SETTINGS } from '../setup/settings.ts';
import { checkReceiver } from './callbacks.ts';
import { catalogOf } from './catalog.ts';
import { JobError, type Jobs } from './jobs.ts';
import type { DashboardStatus, RunList, SettingsView } from './types.ts';

export interface DataOptions {
  store: RunStore;
  /** Null when the dashboard was started without an app: it shows runs but can't start one. */
  jobs: Jobs | null;
  app: DashboardStatus['app'];
  /** The key the callback checker signs with. Without one, the dashboard can't check a receiver. */
  callbackSecret?: string;
  /** Sends the checker's callbacks. Defaults to the global fetch; tests pass a fake. */
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  /** Stamps a kept run on testnet. Without it, the dashboard can't stamp. */
  stamp?: (run: StoredRun) => Promise<ReportStamp>;
  /** Your settings and scenarios, under .prova. Without them, the dashboard shows Prova's own and changes nothing. */
  setup?: { settings: SettingsStore; scenarios: ScenarioStore };
}

// The report styles itself and loads its fonts. Nothing in it should ever run.
const REPORT_POLICY =
  "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'none'";

/**
 * What the dashboard page reads, under /data. The paths end in .json and .html
 * so a folder of plain files can answer the same ones: that is how the sample
 * on useprova.dev works.
 */
export function dataRoutes({ store, jobs, app, setup, callbackSecret, fetch, stamp }: DataOptions) {
  const routes = new Hono();

  routes.use('*', async (c, next) => {
    await next();
    c.header('cache-control', 'no-store');
  });

  routes.get('/status.json', (c) =>
    c.json({
      mode: 'live',
      app: jobs ? app : null,
      job: jobs?.current() ?? null,
      canStamp: Boolean(stamp),
    } satisfies DashboardStatus),
  );

  routes.get('/runs.json', async (c) => c.json((await store.list()) satisfies RunList));

  routes.get('/runs/:file', async (c) => {
    const match = /^(.+)\.(json|html)$/.exec(c.req.param('file'));
    const run = match ? await store.get(match[1]!) : null;
    if (!run) return c.json({ error: 'No such run' }, 404);
    if (match![2] === 'json') return c.json(run);
    const sig = run.signature;
    const stamp = run.stamp?.digest === sig?.digest ? run.stamp : undefined;
    const seal = sig && {
      signer: sig.signer,
      digest: sig.digest,
      file: `.prova/runs/${run.id}.json`,
      ...(stamp ? { stamp } : {}),
    };
    return c.html(toHtml(run.report, seal ? { seal } : {}), 200, {
      'content-security-policy': REPORT_POLICY,
    });
  });

  routes.post('/runs', async (c) => {
    if (!jobs) return c.json({ error: 'Start the dashboard with your app to run it from here' }, 409);
    const body = (await c.req.json().catch(() => null)) as { only?: unknown } | null;
    const only = body?.only ?? null;
    if (!body || (only !== null && !(Array.isArray(only) && only.every((id) => typeof id === 'string'))))
      return c.json({ error: 'Send { "only": ["scenario.id"] }, or {} for every scenario' }, 400);
    try {
      return c.json(await jobs.start(only as string[] | null), 202);
    } catch (e) {
      if (e instanceof JobError) return c.json({ error: e.message }, e.status);
      throw e;
    }
  });

  // Puts a kept run's signed digest on testnet. Takes a few seconds: Horizon waits for the ledger.
  routes.post('/runs/:id/stamp', async (c) => {
    if (!stamp) return c.json({ error: 'This dashboard can’t stamp runs' }, 409);
    const run = await store.get(c.req.param('id'));
    if (!run) return c.json({ error: 'No such run' }, 404);
    try {
      const put = await stamp(run);
      return c.json(await store.addStamp(run.id, put));
    } catch (e) {
      if (e instanceof StampError) return c.json({ error: e.message }, 400);
      if (e instanceof HorizonError) return c.json({ error: e.message }, 502);
      throw e;
    }
  });

  routes.get('/callbacks/key.json', (c) =>
    callbackSecret
      ? c.json({ signingKey: Keypair.fromSecret(callbackSecret).publicKey() })
      : c.json({ error: 'This dashboard can’t check receivers' }, 404),
  );

  // Sends callbacks to a receiver on your machine or anywhere, and says how it answered.
  routes.post('/callbacks/check', async (c) => {
    if (!callbackSecret) return c.json({ error: 'This dashboard can’t check receivers' }, 409);
    const body = (await c.req.json().catch(() => null)) as { url?: unknown } | null;
    const url = typeof body?.url === 'string' ? body.url.trim() : '';
    try {
      new URL(url);
    } catch {
      return c.json({ error: 'Send { "url": "http://localhost:3000/callbacks" }' }, 400);
    }
    try {
      return c.json(await checkReceiver(url, { secret: callbackSecret, ...(fetch ? { fetch } : {}) }));
    } catch (e) {
      return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });

  routes.get('/scenarios.json', async (c) => {
    const mine = setup ? await setup.scenarios.list() : { scenarios: [], broken: [] };
    return c.json(catalogOf(mine.scenarios, mine.broken));
  });

  // Checks a scenario without saving it, for the editor to say what's wrong as you go.
  routes.post('/scenarios/check', async (c) => {
    const check = checkScenario(await c.req.json().catch(() => null));
    return c.json(check.ok ? { ok: true, problems: [] } : check);
  });

  routes.put('/scenarios/:id', async (c) => {
    if (!setup) return c.json({ error: 'This dashboard can’t save scenarios' }, 409);
    const body = (await c.req.json().catch(() => null)) as { id?: unknown } | null;
    if (body?.id !== c.req.param('id'))
      return c.json({ error: 'The id in the address and in the scenario differ' }, 400);
    try {
      return c.json(await setup.scenarios.save(body));
    } catch (e) {
      if (e instanceof ScenarioError)
        return c.json({ error: 'The scenario doesn’t hold', problems: e.problems }, 400);
      throw e;
    }
  });

  routes.delete('/scenarios/:id', async (c) => {
    if (!setup) return c.json({ error: 'This dashboard can’t delete scenarios' }, 409);
    return (await setup.scenarios.remove(c.req.param('id')))
      ? c.body(null, 204)
      : c.json({ error: 'No such scenario' }, 404);
  });

  routes.get('/settings.json', async (c) => {
    const view: SettingsView = { specs: [...SETTINGS], values: {}, problem: null };
    try {
      if (setup) view.values = await setup.settings.read();
    } catch (e) {
      view.problem = e instanceof Error ? e.message : String(e);
    }
    return c.json(view);
  });

  routes.put('/settings', async (c) => {
    if (!setup) return c.json({ error: 'This dashboard can’t save settings' }, 409);
    try {
      const values = await setup.settings.write(await c.req.json().catch(() => null));
      return c.json({ specs: [...SETTINGS], values, problem: null } satisfies SettingsView);
    } catch (e) {
      if (e instanceof SettingsError)
        return c.json({ error: 'The settings don’t hold', problems: e.problems }, 400);
      throw e;
    }
  });

  return routes;
}
