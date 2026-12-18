import { join } from 'node:path';
import { PROVA_DIR } from './files.ts';
import { ScenarioStore, type BrokenScenario } from './scenario-store.ts';
import type { CustomScenario } from './scenario.ts';
import { SettingsStore } from './settings-store.ts';
import type { Settings } from './settings.ts';

/** What every run in a folder starts from: your settings and your scenarios. */
export interface Setup {
  settings: Settings;
  scenarios: CustomScenario[];
  /** Scenario files that couldn't be read, left out of runs. */
  broken: BrokenScenario[];
}

/** Reads the setup kept under `cwd`/.prova. A settings file broken by hand throws: a run shouldn't quietly ignore it. */
export async function readSetup(cwd: string): Promise<Setup> {
  const dir = join(cwd, PROVA_DIR);
  const [settings, { scenarios, broken }] = await Promise.all([
    new SettingsStore(dir).read(),
    new ScenarioStore(dir).list(),
  ]);
  return { settings, scenarios, broken };
}
