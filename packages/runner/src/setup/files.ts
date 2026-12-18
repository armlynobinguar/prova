import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** Prova's own folder under the one you run it in: runs, settings and your scenarios. */
export const PROVA_DIR = '.prova';

/** Reads JSON, or null when there is no such file. */
export async function readJson(path: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`${path} isn’t JSON`);
  }
}

/** Writes JSON whole or not at all, so a run starting meanwhile never reads half a file. */
export async function writeJson(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const part = join(dirname(path), `.${Date.now()}-${Math.random().toString(36).slice(2)}.part`);
  await writeFile(part, `${JSON.stringify(value, null, 2)}\n`);
  await rename(part, path);
}
