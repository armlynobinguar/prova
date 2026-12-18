import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { readJson, writeJson } from './files.ts';
import { checkScenario, type CustomScenario } from './scenario.ts';

/** A file in the folder that isn't a scenario Prova can run, and why. */
export interface BrokenScenario {
  file: string;
  problems: string[];
}

export class ScenarioError extends Error {
  constructor(readonly problems: string[]) {
    super(problems.join('; '));
  }
}

const NAME = /^[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9-]*\.json$/;

/** Scenarios you wrote, one JSON file each in `.prova/scenarios`, named by id. */
export class ScenarioStore {
  readonly dir: string;

  constructor(provaDir: string) {
    this.dir = join(provaDir, 'scenarios');
  }

  /** Every scenario that holds, in id order, and the files that don't. */
  async list(): Promise<{ scenarios: CustomScenario[]; broken: BrokenScenario[] }> {
    let names: string[];
    try {
      names = (await readdir(this.dir)).filter((n) => n.endsWith('.json')).sort();
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { scenarios: [], broken: [] };
      throw e;
    }
    const scenarios: CustomScenario[] = [];
    const broken: BrokenScenario[] = [];
    for (const file of names) {
      let check;
      try {
        check = checkScenario(await readJson(join(this.dir, file)));
      } catch (e) {
        broken.push({ file, problems: [e instanceof Error ? e.message : String(e)] });
        continue;
      }
      if (!check.ok) broken.push({ file, problems: check.problems });
      else if (`${check.scenario.id}.json` !== file)
        broken.push({
          file,
          problems: [`its id is ${check.scenario.id}: name the file ${check.scenario.id}.json`],
        });
      else scenarios.push(check.scenario);
    }
    return { scenarios, broken };
  }

  /** Just the ones that run. */
  async runnable(): Promise<CustomScenario[]> {
    return (await this.list()).scenarios;
  }

  /** Checks and saves, replacing one with the same id. */
  async save(input: unknown): Promise<CustomScenario> {
    const check = checkScenario(input);
    if (!check.ok) throw new ScenarioError(check.problems);
    await writeJson(join(this.dir, `${check.scenario.id}.json`), check.scenario);
    return check.scenario;
  }

  /** Deletes one. False when there was none by that id. */
  async remove(id: string): Promise<boolean> {
    const file = `${id}.json`;
    // The id comes from a URL: only a scenario's own file name may be deleted.
    if (!NAME.test(file)) return false;
    try {
      await rm(join(this.dir, file));
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw e;
    }
  }
}
