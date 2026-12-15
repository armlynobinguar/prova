import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AppUnderTest } from '../types.ts';
import { UsageError } from './args.ts';

/**
 * Imports an app file and returns its default export, or its `app` export.
 * TypeScript works too: the `prova` command registers a loader for it.
 */
export async function loadApp(file: string, cwd = process.cwd()): Promise<AppUnderTest> {
  const path = resolve(cwd, file);
  if (!existsSync(path)) throw new UsageError(`No file at ${path}`);
  const mod = (await import(pathToFileURL(path).href)) as { default?: unknown; app?: unknown };
  const candidate = mod.default ?? mod.app;
  const app = candidate as Partial<AppUnderTest> | undefined;
  if (!app || typeof app.run !== 'function') {
    throw new UsageError(`${file} must export default an app with an async run(ctx). See prova init`);
  }
  return { ...app, name: typeof app.name === 'string' && app.name ? app.name : file } as AppUnderTest;
}
