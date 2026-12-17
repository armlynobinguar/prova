import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { localOnly } from './guard.ts';
import { pageRoutes } from './page.ts';
import { dataRoutes, type DataOptions } from './routes.ts';

export interface DashboardOptions extends DataOptions {
  /** The built page. Defaults to apps/web/dist. */
  pageDir?: string;
}

/** The whole dashboard as one app: the page, and what it reads under /data. */
export function dashboardApp(o: DashboardOptions) {
  const app = new Hono();
  app.use('*', localOnly());
  app.route('/data', dataRoutes(o));
  app.route('/', pageRoutes(o.pageDir));
  return app;
}

export interface RunningDashboard {
  url: string;
  close: () => Promise<void>;
}

/** Serves the dashboard on this machine only. Port 0 picks a free one. Rejects when the port is taken. */
export function startDashboard(o: DashboardOptions & { port: number }): Promise<RunningDashboard> {
  return new Promise((resolve, reject) => {
    const server = serve(
      { fetch: dashboardApp(o).fetch, port: o.port, hostname: '127.0.0.1' },
      (info: AddressInfo) =>
        resolve({
          url: `http://localhost:${info.port}`,
          close: () => new Promise((done) => server.close(() => done())),
        }),
    );
    server.once('error', reject);
  });
}
