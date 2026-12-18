import { describeTrigger, type Action, type Scenario } from '@prova/anchor';
import type { BrokenScenario } from '../setup/scenario-store.ts';
import { coreCatalog, type CustomScenario } from '../setup/scenario.ts';
import type { CatalogEntry, ScenarioCatalog } from './types.ts';

const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

/** An action in words, the way the run log says it: "auth.jwtTtlSeconds = 60". */
export function describeAction(action: Action): string[] {
  if ('outage' in action) {
    const { seconds, paths = [], status = 503 } = action.outage;
    return [`outage: ${status} on ${paths.length ? paths.join(', ') : 'every SEP route'} for ${seconds} s`];
  }
  return Object.entries(action.to).map(([key, value]) => `${action.set}.${key} = ${show(value)}`);
}

function entry(s: Scenario | CustomScenario, custom: boolean): CatalogEntry {
  const checkAs = 'checkAs' in s ? s.checkAs : undefined;
  return {
    id: s.id,
    code: s.code,
    group: s.group,
    name: s.name,
    does: s.does,
    expect: s.expect,
    custom,
    ...(checkAs !== undefined ? { checkAs } : {}),
    story: s.steps.map((step) => ({
      name: step.name,
      when: describeTrigger(step.when),
      did: step.do.flatMap(describeAction),
    })),
    source: structuredClone(s),
  };
}

/** Every scenario a run can use, core ones first, each with its steps in words. */
export function catalogOf(custom: CustomScenario[] = [], broken: BrokenScenario[] = []): ScenarioCatalog {
  return {
    scenarios: [...coreCatalog().map((s) => entry(s, false)), ...custom.map((s) => entry(s, true))],
    broken,
  };
}
