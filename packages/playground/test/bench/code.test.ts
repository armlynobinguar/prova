import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { curlFor, planFor, scriptFor, startsLate, testFor } from '../../src/bench/code.ts';
import { draftOf, REQUESTS, requestById, VARIABLES, type Draft } from '../../src/bench/collection.ts';
import { Variables } from '../../src/bench/variables.ts';
import { ORIGIN, serveAnchor, world } from './world.ts';

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const tsx = createRequire(join(root, '..', 'anchor', 'package.json')).resolve('tsx/cli');
const vitest = join(dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs');

/** A page nobody has used yet: only the callback address was typed in. */
function fresh() {
  const vars = new Variables(VARIABLES);
  vars.set('anchor', ORIGIN, null);
  vars.set('account', 'G1', null);
  vars.set('callback_url', 'https://example.com/callbacks', 'you');
  return vars.list();
}
const of = (id: string, change: (d: Draft) => void = () => {}) => {
  const t = requestById(id)!;
  const draft = draftOf(t);
  change(draft);
  return { draft, title: t.title, variables: fresh(), origin: ORIGIN };
};

// The code has to find its packages, so it runs from a folder inside this one.
let folder: string;
beforeAll(() => {
  mkdirSync(join(root, '.generated'), { recursive: true });
  folder = mkdtempSync(join(root, '.generated', 'run-'));
});
afterAll(() => rmSync(join(root, '.generated'), { recursive: true, force: true }));

describe('planFor', () => {
  it('finds everything a request needs, in order', () => {
    const plan = planFor(draftOf(requestById('transfer')!), fresh());
    expect(plan.steps.map((s) => s.id)).toEqual([
      'toml',
      'challenge',
      'token',
      'sender',
      'receiver',
      'quote-info',
      'quote',
    ]);
    expect(plan.missing).toEqual([]);
  });

  it('names what nothing can fill', () => {
    const vars = new Variables(VARIABLES).list();
    expect(planFor(draftOf(requestById('callback')!), vars).missing).toEqual(['callback_url']);
    expect(planFor({ ...draftOf(requestById('toml')!), body: '{{mine}}' }, vars).missing).toEqual(['mine']);
  });

  it('uses a value you typed instead of the steps that would fill it, unless it is a secret', () => {
    const vars = new Variables(VARIABLES);
    vars.set('transaction_id', 'abc', 'you');
    vars.set('token', 'eyJmine', 'you');
    const plan = planFor(draftOf(requestById('status')!), vars.list());
    expect(plan.given).toEqual([['transaction_id', 'abc']]);
    expect(plan.steps.map((s) => s.id)).toEqual(['toml', 'challenge', 'token']);
  });
});

describe('curl', () => {
  it('works in a shell, with the token from outside and the values quoted', async () => {
    const w = world();
    for (const id of ['toml', 'challenge', 'token']) await w.run(id);
    const draft = draftOf(requestById('sender')!);
    draft.body = JSON.stringify({ type: 'sep31-sender', first_name: "O'Brien $HOME `id`" });
    draft.headers.push({ name: 'X-Note', value: "it's $5" });
    const built = w.bench.build(draft);
    if (!built.ok) throw new Error('not built');
    const curl = curlFor(built.request, ORIGIN, 'http://localhost:8080');
    expect(curl).not.toContain('eyJ');
    expect(curl).not.toContain(ORIGIN);

    const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
    const show = 'curl() { printf "%s\\n" "$@"; }\n';
    const { stdout } = await run(bash, ['-c', show + curl], { env: { ...process.env, TOKEN: 'secret-1' } });
    expect(stdout.trimEnd().split('\n')).toEqual([
      '-X',
      'PUT',
      'http://localhost:8080/sep12/customer',
      '-H',
      'Authorization: Bearer secret-1',
      '-H',
      "x-note: it's $5",
      '-H',
      'content-type: application/json',
      '-d',
      draft.body,
    ]);
  });
});

describe('TypeScript', () => {
  it('never has a real token or account in it', async () => {
    const w = world();
    await w.guided.runAll();
    const t = requestById('transfer')!;
    const o = { draft: draftOf(t), title: t.title, variables: w.bench.vars.list(), origin: ORIGIN };
    for (const code of [
      scriptFor(o, 'http://localhost:8080'),
      testFor({ ...o, scenario: null, startLate: false, status: null }),
    ]) {
      expect(code).not.toContain(w.guided.session.token!);
      expect(code).not.toContain(w.guided.session.keypair.publicKey());
      expect(code).not.toContain(w.guided.session.keypair.secret());
      expect(code).not.toContain(ORIGIN);
    }
  });

  it('runs on its own against an anchor, for every request in the collection', async () => {
    const anchor = await serveAnchor();
    try {
      const odd = of('sender', (d) => {
        d.url = `${ORIGIN}/sep12/customer`;
        d.body =
          '{"type": "sep31-sender", "first_name": "O\'Brien `${x}` \\\\ {{amount}}", "note": ["a", {}, null]}';
      });
      const bare = of('pay', (d) => (d.body = d.body.replace('"{{amount}}"', '{{amount}}')));
      const all = [
        ...REQUESTS.map((r) => ({ id: r.id, o: of(r.id) })),
        { id: 'odd', o: odd },
        { id: 'bare', o: bare },
      ];
      for (const { id, o } of all) writeFileSync(join(folder, `${id}.ts`), scriptFor(o, anchor.url));
      const main = all.map(({ id }) => `console.log('== ${id}');\nawait import('./${id}.ts');`).join('\n');
      writeFileSync(join(folder, 'main.ts'), main);
      writeFileSync(join(folder, 'package.json'), '{"type":"module"}');
      const { stdout } = await run(process.execPath, [tsx, join(folder, 'main.ts')], {
        env: { ...process.env, ANCHOR: anchor.url },
      });
      const statuses = [...stdout.matchAll(/^== (\S+)\r?\n(\d+)/gm)].map((m) => [m[1], Number(m[2])]);
      expect(statuses.map(([id]) => id)).toEqual(all.map(({ id }) => id));
      expect(statuses.filter(([id, s]) => id !== 'odd' && (s as number) >= 300)).toEqual([]);
    } finally {
      await anchor.close();
    }
  }, 60_000);
});

describe('a Prova test', () => {
  it('passes, for every request and for requests under scenarios', async () => {
    const plain = REQUESTS.map((r) => ({
      name: r.id,
      code: testFor({ ...of(r.id), scenario: null, startLate: false, status: null }),
    }));
    // What the playground saw, so what the test must see too.
    const seen: [scenario: string, request: string, status: number][] = [
      ['sep10.wrong-network', 'challenge', 200],
      ['sep12.rejected', 'sender-status', 200],
      ['sep12.rejected', 'transfer', 400],
      ['sep12.needs-info', 'transfer', 400],
      ['sep38.pair-declined', 'price', 400],
      ['sep38.pair-declined', 'quote', 400],
      ['sep31.anchor-5xx', 'transfer', 503],
      ['sep31.refund', 'status', 200],
      ['sep31.memo-mismatch', 'pay', 201],
      // The way to these goes through a step the scenario stops, so it starts after it.
      ['sep10.bad-signature', 'sender', 202],
      ['sep31.anchor-5xx', 'status', 200],
    ];
    const under = seen.map(([id, request, status]) => {
      const o = of(request);
      const startLate = startsLate(id, o.draft, o.variables);
      return {
        name: `${id}.${request}`,
        code: testFor({ ...o, scenario: { id, name: id }, startLate, status }),
      };
    });
    for (const { name, code } of [...plain, ...under]) writeFileSync(join(folder, `${name}.test.ts`), code);
    writeFileSync(join(folder, 'vitest.config.mjs'), `export default { test: { include: ['*.test.ts'] } };`);
    const report = join(folder, 'report.json');
    await run(process.execPath, [
      vitest,
      'run',
      '--root',
      folder,
      '--reporter=json',
      `--outputFile=${report}`,
    ]).catch(() => {});
    const { testResults, numPassedTests } = JSON.parse(
      (await import('node:fs')).readFileSync(report, 'utf8'),
    ) as {
      numPassedTests: number;
      testResults: {
        name: string;
        status: string;
        message: string;
        assertionResults: { failureMessages: string[] }[];
      }[];
    };
    const failures = testResults
      .filter((t) => t.status !== 'passed')
      .map((t) => `${t.name}: ${t.message || t.assertionResults.flatMap((a) => a.failureMessages).join()}`);
    expect(failures).toEqual([]);
    expect(numPassedTests).toBe(plain.length + under.length);
  }, 90_000);
});
