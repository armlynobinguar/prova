import { coreScenarios, loadConfig, transferScenarios, type Scenario } from '@prova/anchor';
import { Keypair } from '@stellar/stellar-sdk';
import { checkFor } from './checks/index.ts';
import { closest } from './closest.ts';
import { ANCHOR_URL } from './harness.ts';
import { runScenario, type RunOptions } from './run.ts';
import type { CustomScenario } from './setup/scenario.ts';
import type { AppUnderTest, RunReport, ScenarioResult } from './types.ts';

export interface SuiteOptions extends RunOptions {
  /** Only these scenario ids, in catalog order. Default: every core scenario. */
  only?: string[];
  /** Also run the 14 transfer scenarios (SEP-24 and SEP-6), after the core ones. `only` reaches them either way. */
  transfers?: boolean;
  /** Called as each scenario finishes, e.g. to print progress. */
  onResult?: (result: ScenarioResult, index: number, total: number) => void;
}

/**
 * The ids of the core scenarios, then the transfer scenarios when asked for,
 * then of `extra` ones you wrote, in the order they run.
 */
export function scenarioIds(extra: readonly Scenario[] = [], o: { transfers?: boolean } = {}): string[] {
  const config = loadConfig({
    PROVA_PUBLIC_URL: ANCHOR_URL,
    PROVA_SIGNING_SECRET: Keypair.random().secret(),
    PROVA_JWT_SECRET: 'x'.repeat(48),
  });
  return [...coreScenarios(config), ...(o.transfers ? transferScenarios(config) : []), ...extra].map(
    (s) => s.id,
  );
}

/**
 * Runs `app` against every scenario (or `only` those), one fresh anchor each,
 * checks each run, and returns the report: a verdict per scenario with the
 * evidence behind it.
 */
export async function runApp(app: AppUnderTest, o: SuiteOptions = {}): Promise<RunReport> {
  const all = scenarioIds(o.scenarios, { transfers: true });
  const unknown = (o.only ?? []).filter((id) => !all.includes(id));
  if (unknown.length) {
    const meant = unknown.map((id) => closest(id, all));
    const hint = meant.every((id) => id !== null)
      ? `Did you mean ${meant.join(', ')}?`
      : `Known: ${all.join(', ')}`;
    throw new Error(`No scenario called ${unknown.join(', ')}. ${hint}`);
  }
  const ids = o.only
    ? all.filter((id) => o.only!.includes(id))
    : scenarioIds(o.scenarios, { transfers: o.transfers ?? false });

  const started = Date.now();
  const results: ScenarioResult[] = [];
  for (const [i, id] of ids.entries()) {
    const run = await runScenario(app, id, o);
    const s = run.scenario;
    const result: ScenarioResult = {
      id: s.id,
      code: s.code,
      group: s.group,
      name: s.name,
      does: s.does,
      expect: s.expect,
      ...(o.scenarios?.some((c) => c.id === s.id) ? { custom: true } : {}),
      ...checkFor((s as CustomScenario).checkAs ?? s.id)(run.evidence),
      durationMs: run.durationMs,
      virtualMs: run.virtualMs,
      evidence: run.evidence,
    };
    results.push(result);
    o.onResult?.(result, i, ids.length);
  }
  return {
    version: 1,
    app: app.name,
    startedAt: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    struck: results.filter((r) => r.verdict === 'struck').length,
    refused: results.filter((r) => r.verdict === 'refused').length,
    results,
  };
}
