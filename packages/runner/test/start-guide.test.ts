import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, expect, it } from 'vitest';
import { loadApp } from '../src/cli/load.ts';
import { APP_TEMPLATE } from '../src/cli/template.ts';
import { runApp } from '../src/suite.ts';

// Inside the package, so the app finds the Stellar SDK the way a project with it installed would.
const here = fileURLToPath(new URL('.', import.meta.url));
const dir = mkdtempSync(join(here, '.start-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const struck = async (source: string) => {
  writeFileSync(join(dir, 'app.ts'), source);
  const report = await runApp(await loadApp('app.ts', dir));
  return report.results.filter((r) => r.verdict === 'struck').map((r) => r.id);
};

it('docs/START.md is right about what its code gets struck', async () => {
  const guide = readFileSync(join(here, '..', '..', '..', 'docs', 'START.md'), 'utf8');
  const [login, body] = [...guide.matchAll(/```ts\n([\s\S]*?)```/g)].map((m) => m[1]!);
  const filled = `${APP_TEMPLATE.replace(/async run\(ctx\) \{[\s\S]*?\n {2}\},/, () => `async run(ctx) {\n${body}\n  },`)}\n${login}`;

  const starter = await struck(APP_TEMPLATE);
  expect(starter).toEqual(['sep1.toml', 'sep10.wrong-network', 'sep10.bad-signature']);
  const loggedIn = await struck(filled);
  expect(loggedIn).toEqual(['sep1.toml', 'sep10.challenge', 'sep10.wrong-network', 'sep10.bad-signature']);
  const trusting = await struck(filled.replace('if (!genuine)', 'if (false)'));
  expect(trusting).not.toContain('sep10.wrong-network');
  expect(trusting).not.toContain('sep10.bad-signature');
}, 30_000);
