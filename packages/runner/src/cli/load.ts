import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';
import type { AppUnderTest } from '../types.ts';
import { UsageError } from './args.ts';

/**
 * Imports an app file and returns its default export, or its `app` export.
 * Goes through tsx, so TypeScript works whether or not the app's project is an
 * ES module one.
 */
export async function loadApp(file: string, cwd = process.cwd()): Promise<AppUnderTest> {
  const path = resolve(cwd, file);
  if (!existsSync(path)) throw new UsageError(`No file at ${path}`);
  const mod = (await tsImport(pathToFileURL(path).href, import.meta.url)) as {
    default?: unknown;
    app?: unknown;
  };
  // A file compiled as CommonJS keeps its exports one level down, under `default`.
  const inner = (mod.default as { default?: unknown } | undefined)?.default;
  const candidate = inner ?? mod.default ?? mod.app;
  const app = candidate as Partial<AppUnderTest> | undefined;
  if (!app || typeof app.run !== 'function') {
    throw new UsageError(
      `${file} must export default an app with an async run(ctx). npx useprova init writes one to start from`,
    );
  }
  return { ...app, name: typeof app.name === 'string' && app.name ? app.name : file } as AppUnderTest;
}
