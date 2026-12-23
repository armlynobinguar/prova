import { Hono } from 'hono';
import type { AnchorEnv } from '../app.ts';
import { sepError } from '../errors.ts';
import type { ActiveScenario, ScenarioEngine } from './engine.ts';
import { isTransferScenario } from './transfers.ts';
import type { Scenario } from './types.ts';

const summary = (s: Scenario) => ({
  id: s.id,
  code: s.code,
  group: s.group,
  name: s.name,
  does: s.does,
  expect: s.expect,
  steps: s.steps.map((step) => step.name),
});

const activeView = (a: ActiveScenario | null) =>
  a && {
    id: a.scenario.id,
    name: a.scenario.name,
    startedAt: new Date(a.startedAt).toISOString(),
    fired: a.fired,
  };

/**
 * Prova's scenario API, under /_prova: list the scenarios, start one, see
 * which steps fired, stop it. Not part of any SEP.
 */
export function scenarioRoutes(engine: ScenarioEngine) {
  const routes = new Hono<AnchorEnv>();

  // The transfer scenarios are listed on their own, so `scenarios` stays the 14 core ones (and any of yours).
  routes.get('/scenarios', (c) =>
    c.json({
      scenarios: engine
        .list()
        .filter((s) => !isTransferScenario(s))
        .map(summary),
      transfers: engine.list().filter(isTransferScenario).map(summary),
      active: activeView(engine.active),
    }),
  );

  routes.get('/scenarios/active', (c) => c.json({ active: activeView(engine.active) }));

  routes.post('/scenarios/:id/start', (c) => {
    const id = c.req.param('id');
    if (!engine.find(id)) return sepError(c, 404, `No scenario called ${id}`);
    return c.json({ active: activeView(engine.start(id)) }, 201);
  });

  // Stops the running scenario and puts every rule back. Safe to call when none is running.
  routes.delete('/scenarios/active', (c) => {
    engine.stop();
    return c.body(null, 204);
  });

  routes.get('/scenarios/log', (c) =>
    c.json({ steps: engine.log().map((r) => ({ ...r, at: new Date(r.at).toISOString() })) }),
  );
  routes.delete('/scenarios/log', (c) => {
    engine.clearLog();
    return c.body(null, 204);
  });

  return routes;
}
