import type { CatalogEntry } from '@prova/runner/dashboard';
import type { LatestOutcome } from './now.ts';

export interface ScenarioGroup {
  name: string;
  scenarios: (CatalogEntry & { latest: LatestOutcome | null })[];
}

/** Scenarios by group, in catalog order, each with the app's newest verdict on it. */
export function groupScenarios(
  scenarios: readonly CatalogEntry[],
  latest: readonly LatestOutcome[],
): ScenarioGroup[] {
  const groups = new Map<string, ScenarioGroup>();
  for (const s of scenarios) {
    const group = groups.get(s.group) ?? { name: s.group, scenarios: [] };
    group.scenarios.push({ ...s, latest: latest.find((o) => o.id === s.id) ?? null });
    groups.set(s.group, group);
  }
  return [...groups.values()];
}

/** "14 scenarios", "14 scenarios and 2 of yours". */
export function countLine(scenarios: readonly CatalogEntry[]): string {
  const core = scenarios.filter((s) => !s.custom).length;
  const yours = scenarios.length - core;
  const coreText = core === 1 ? '1 scenario' : `${core} scenarios`;
  return yours === 0 ? coreText : `${coreText} and ${yours} of yours`;
}
