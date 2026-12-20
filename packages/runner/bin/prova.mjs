#!/usr/bin/env node
// Registers a TypeScript loader, so `prova run my-app.ts` works without a build.
import { register } from 'tsx/esm/api';

register();
const { endQuietlyWhenUnread, main } = await import('../src/cli/main.ts');
endQuietlyWhenUnread(process.stdout);
const colour = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
process.exitCode = await main(process.argv.slice(2), {
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
  cwd: process.cwd(),
  command: 'pnpm prova',
  colour,
});
