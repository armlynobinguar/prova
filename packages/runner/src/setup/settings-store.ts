import { join } from 'node:path';
import { readJson, writeJson } from './files.ts';
import { checkSettings, type Settings } from './settings.ts';

/** The anchor settings every run uses, kept in `.prova/settings.json`. */
export class SettingsStore {
  readonly file: string;

  constructor(dir: string) {
    this.file = join(dir, 'settings.json');
  }

  /** The saved settings, or none. A file someone broke by hand is said, not ignored. */
  async read(): Promise<Settings> {
    const saved = await readJson(this.file);
    if (saved === null) return {};
    const check = checkSettings(saved);
    if (!check.ok) throw new Error(`${this.file}: ${check.problems.join('; ')}`);
    return check.settings;
  }

  /** Checks and saves. Throws with every problem when they don't hold. */
  async write(input: unknown): Promise<Settings> {
    const check = checkSettings(input);
    if (!check.ok) throw new SettingsError(check.problems);
    await writeJson(this.file, check.settings);
    return check.settings;
  }
}

export class SettingsError extends Error {
  constructor(readonly problems: string[]) {
    super(problems.join('; '));
  }
}
