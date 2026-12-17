import { Hono } from 'hono';
import { toHtml } from '../report/html.ts';
import type { RunStore } from '../runs/store.ts';
import { JobError, type Jobs } from './jobs.ts';
import type { DashboardStatus, RunList } from './types.ts';

export interface DataOptions {
  store: RunStore;
  /** Null when the dashboard was started without an app: it shows runs but can't start one. */
  jobs: Jobs | null;
  app: DashboardStatus['app'];
}

// The report styles itself and loads its fonts. Nothing in it should ever run.
const REPORT_POLICY =
  "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-ancestors 'none'";

/**
 * What the dashboard page reads, under /data. The paths end in .json and .html
 * so a folder of plain files can answer the same ones: that is how the sample
 * on useprova.dev works.
 */
export function dataRoutes({ store, jobs, app }: DataOptions) {
  const routes = new Hono();

  routes.use('*', async (c, next) => {
    await next();
    c.header('cache-control', 'no-store');
  });

  routes.get('/status.json', (c) =>
    c.json({ mode: 'live', app: jobs ? app : null, job: jobs?.current() ?? null } satisfies DashboardStatus),
  );

  routes.get('/runs.json', async (c) => c.json((await store.list()) satisfies RunList));

  routes.get('/runs/:file', async (c) => {
    const match = /^(.+)\.(json|html)$/.exec(c.req.param('file'));
    const run = match ? await store.get(match[1]!) : null;
    if (!run) return c.json({ error: 'No such run' }, 404);
    if (match![2] === 'json') return c.json(run);
    return c.html(toHtml(run.report), 200, { 'content-security-policy': REPORT_POLICY });
  });

  routes.post('/runs', async (c) => {
    if (!jobs) return c.json({ error: 'Start the dashboard with your app to run it from here' }, 409);
    const body = (await c.req.json().catch(() => null)) as { only?: unknown } | null;
    const only = body?.only ?? null;
    if (!body || (only !== null && !(Array.isArray(only) && only.every((id) => typeof id === 'string'))))
      return c.json({ error: 'Send { "only": ["scenario.id"] }, or {} for every scenario' }, 400);
    try {
      return c.json(jobs.start(only as string[] | null), 202);
    } catch (e) {
      if (e instanceof JobError) return c.json({ error: e.message }, e.status);
      throw e;
    }
  });

  return routes;
}
