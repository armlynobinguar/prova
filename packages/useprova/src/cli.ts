#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { endQuietlyWhenUnread, main } from '@prova/runner/cli';

/** Filled in by the build, from package.json. */
declare const VERSION: string;

const page = (name: string) => fileURLToPath(new URL(`./${name}`, import.meta.url));
endQuietlyWhenUnread(process.stdout);
process.exitCode = await main(process.argv.slice(2), {
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
  cwd: process.cwd(),
  colour: Boolean(process.stdout.isTTY) && !process.env.NO_COLOR,
  pages: { dashboard: page('dashboard'), playground: page('playground') },
  version: VERSION,
});
