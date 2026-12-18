import type { AddressInfo } from 'node:net';
import { createServer } from 'node:net';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main } from '../src/cli/main.ts';
import type { DashboardStatus, RunList } from '../src/dashboard/types.ts';
import { RunStore } from '../src/runs/store.ts';
import { verifySigned } from '../src/sign/signature.ts';
import { fakeHorizon, serveFake } from './stamp-fake.ts';
import type { RunReport } from '../src/types.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'prova-cli-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function prova(...args: string[]) {
  let out = '';
  let err = '';
  const code = await main(args, { out: (t) => (out += t), err: (t) => (err += t), cwd: dir, colour: false });
  return { code, out, err };
}

describe('prova run', () => {
  it('prints the verdicts, writes the reports and exits 1 when something is refused', async () => {
    const files = [
      '--html',
      'report.html',
      '--json',
      'report.json',
      '--junit',
      'r.xml',
      '--markdown',
      'r.md',
    ];
    const r = await prova('run', '--demo', ...files, '--no-evidence');
    expect(r.code).toBe(1);
    expect(r.out).toContain('✗ refused  S10  JWT expires mid-flow');
    expect(r.out).toMatch(/12 struck, 2 refused of 14 scenarios/);
    expect(readFileSync(join(dir, 'report.html'), 'utf8')).toContain('12/14 scenarios');
    const json = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8')) as RunReport;
    expect(json).toMatchObject({ version: 1, struck: 12, refused: 2 });
    expect(readFileSync(join(dir, 'r.xml'), 'utf8')).toContain('tests="14" failures="2"');
    expect(readFileSync(join(dir, 'r.md'), 'utf8')).toContain('2 of 14 scenarios refused');
  });

  it('keeps each run for the dashboard, unless told not to', async () => {
    const first = await prova('run', '--demo', '--only', 'sep1.toml');
    expect(first.out).toContain('Kept as run 1 in');
    await prova('run', '--demo', '--only', 'sep1.toml', '--quiet');
    await prova('run', '--demo', '--only', 'sep1.toml', '--no-save');
    const { runs } = await new RunStore(join(dir, '.prova', 'runs')).list();
    expect(runs.map((r) => r.number)).toEqual([2, 1]);
  });

  it('still gives its verdict when the run can’t be kept', async () => {
    writeFileSync(join(dir, 'taken'), 'a file, not a folder');
    const r = await prova('run', '--demo', '--only', 'sep1.toml', '--runs', 'taken');
    expect(r.code).toBe(0);
    expect(r.err).toMatch(/couldn’t keep the run/);
  });

  it('exits 0 when every scenario it ran is struck', async () => {
    const r = await prova('run', '--demo', '--only', 'sep1.toml,sep31.happy-path', '--quiet');
    expect(r.code).toBe(0);
    expect(r.out.trim()).toMatch(/^Prova demo remittance app: 2 struck, 0 refused of 2 scenarios/);
  });

  it('runs an app file', async () => {
    writeFileSync(
      join(dir, 'app.mjs'),
      `export default { name: 'Tiny', async run(ctx) { await ctx.fetch(ctx.baseUrl + '/.well-known/stellar.toml'); await ctx.fetch(ctx.baseUrl + '/auth'); } };`,
    );
    const r = await prova('run', 'app.mjs', '--only', 'sep1.toml');
    expect(r.code).toBe(0);
    expect(r.out).toContain('Tiny: 1 struck');
  });

  it.each([
    [['run', 'missing.ts'], /No file at/],
    [['run', '--demo', '--only', 'sep1.tmol'], /No scenario called sep1.tmol/],
    [['run'], /needs an app file/],
  ])('explains %j and exits 2', async (args, message) => {
    const r = await prova(...(args as string[]));
    expect(r.code).toBe(2);
    expect(r.err).toMatch(message as RegExp);
  });

  it('refuses a file that exports no app', async () => {
    writeFileSync(join(dir, 'not-an-app.mjs'), 'export const x = 1;');
    const r = await prova('run', 'not-an-app.mjs');
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/must export default an app/);
  });
});

describe('prova dashboard', () => {
  /** Opens a dashboard on a free port, hands over its URL, and stops it after. */
  async function opened(args: string[], visit: (url: string) => Promise<void>) {
    let out = '';
    let stop = () => {};
    const stopped = new Promise<void>((done) => (stop = done));
    const code = main(['dashboard', '--port', '0', ...args], {
      out: (t) => (out += t),
      err: (t) => (out += t),
      cwd: dir,
      colour: false,
      stop: stopped,
    });
    await expect.poll(() => out).toContain('Runs from');
    try {
      await visit(/http:\/\/localhost:\d+/.exec(out)![0].replace('localhost', '127.0.0.1'));
    } finally {
      stop();
    }
    return { code: await code, out };
  }

  it('shows the runs prova run kept', async () => {
    await prova('run', '--demo', '--only', 'sep1.toml', '--quiet');
    const r = await opened([], async (url) => {
      const list = (await (await fetch(`${url}/data/runs.json`)).json()) as RunList;
      expect(list.runs).toMatchObject([{ number: 1, struck: 1 }]);
    });
    expect(r.code).toBe(0);
    expect(r.out).toContain('start it with the app');
  });

  it('runs an app file as it is now, not as it was at the start', async () => {
    const write = (path: string) =>
      writeFileSync(
        join(dir, 'app.mjs'),
        `export default { name: 'Tiny', async run(ctx) { await ctx.fetch(ctx.baseUrl + '${path}'); await ctx.fetch(ctx.baseUrl + '/auth'); } };`,
      );
    write('/auth');
    await opened(['app.mjs'], async (url) => {
      const status = async () => (await (await fetch(`${url}/data/status.json`)).json()) as DashboardStatus;
      const run = async () => {
        await fetch(`${url}/data/runs`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{"only":["sep1.toml"]}',
        });
        await expect.poll(async () => (await status()).job?.state, { timeout: 5_000 }).toBe('done');
        return (await status()).job!.finished[0]!.verdict;
      };
      expect((await status()).app).toEqual({ name: 'Tiny', command: 'prova run app.mjs' });
      expect(await run()).toBe('refused');
      write('/.well-known/stellar.toml');
      expect(await run()).toBe('struck');
    });
  });

  it('explains a missing app before it opens', async () => {
    const r = await prova('dashboard', 'missing.ts');
    expect(r).toMatchObject({ code: 2 });
    expect(r.err).toMatch(/No file at/);
  });
});

describe('signing', () => {
  it('signs the JSON report and the kept run with a key made for the folder', async () => {
    const r = await prova('run', '--demo', '--only', 'sep1.toml', '--json', 'r.json');
    expect(r.out).toMatch(/Made a report key and signed as G[A-Z2-7]{55} \(.*report\.json\)/);
    const signer = /as (G[A-Z2-7]{55})/.exec(r.out)![1]!;
    expect(verifySigned(JSON.parse(readFileSync(join(dir, 'r.json'), 'utf8')), { signer }).ok).toBe(true);
    const store = new RunStore(join(dir, '.prova', 'runs'));
    const [summary] = (await store.list()).runs;
    expect(summary!.seal).toMatchObject({ state: 'signed', signer });
    const again = await prova('run', '--demo', '--only', 'sep1.toml', '--html', 'r.html');
    expect(again.out).toContain(`Signed as ${signer}`);
    // No JSON this time: the page points at the kept run.
    expect(readFileSync(join(dir, 'r.html'), 'utf8')).toMatch(
      /useprova verify \.prova[\\/]runs[\\/]\S+\.json --signer/,
    );
  });

  it('signs nothing with --no-sign, and refuses a broken secret', async () => {
    const r = await prova('run', '--demo', '--only', 'sep1.toml', '--json', 'r.json', '--no-sign');
    expect(JSON.parse(readFileSync(join(dir, 'r.json'), 'utf8'))).not.toHaveProperty('signature');
    expect(r.out).not.toContain('Signed');
    process.env.PROVA_REPORT_SECRET = 'nope';
    try {
      const bad = await prova('run', '--demo', '--only', 'sep1.toml');
      expect(bad.code).toBe(2);
      expect(bad.err).toMatch(/PROVA_REPORT_SECRET must be a Stellar secret seed/);
    } finally {
      delete process.env.PROVA_REPORT_SECRET;
    }
  });
});

describe('prova verify', () => {
  it('checks a signed report and a kept run, and finds what was changed', async () => {
    const r = await prova('run', '--demo', '--only', 'sep10.jwt-expires', '--json', 'r.json');
    const signer = /as (G[A-Z2-7]{55})/.exec(r.out)![1]!;
    const ok = await prova('verify', 'r.json', '--signer', signer);
    expect(ok.code).toBe(0);
    expect(ok.out).toContain(`✓ Signed by ${signer}`);
    expect(ok.out).toContain('0 struck, 1 refused');

    const [summary] = (await new RunStore(join(dir, '.prova', 'runs')).list()).runs;
    expect((await prova('verify', join('.prova', 'runs', `${summary!.id}.json`))).code).toBe(0);

    const report = JSON.parse(readFileSync(join(dir, 'r.json'), 'utf8')) as RunReport;
    writeFileSync(join(dir, 'r.json'), JSON.stringify({ ...report, refused: 0, struck: 1 }));
    const changed = await prova('verify', 'r.json');
    expect(changed.code).toBe(1);
    expect(changed.err).toBe('✗ The report was changed after it was signed\n');
  });

  it('says when it can’t check', async () => {
    await prova('run', '--demo', '--only', 'sep1.toml', '--json', 'r.json', '--no-sign');
    expect((await prova('verify', 'r.json')).err).toBe('✗ The report isn’t signed\n');
    expect((await prova('verify', 'missing.json')).code).toBe(2);
    expect((await prova('verify', 'r.json', '--signer', 'nope')).code).toBe(2);
    expect((await prova('verify')).code).toBe(2);
  });
});

describe('prova run --stamp', () => {
  it('stamps the JSON report, or else the kept run, and goes on when testnet is down', async () => {
    const fake = fakeHorizon();
    const served = await serveFake(fake);
    Object.assign(process.env, served.env);
    try {
      const r = await prova('run', '--demo', '--only', 'sep1.toml', '--json', 'r.json', '--stamp');
      expect(r.out).toMatch(/Stamped on testnet in ledger 1001/);
      const file = JSON.parse(readFileSync(join(dir, 'r.json'), 'utf8')) as { stamp?: unknown };
      expect(file.stamp).toBeDefined();

      await prova('run', '--demo', '--only', 'sep1.toml', '--stamp');
      const store = new RunStore(join(dir, '.prova', 'runs'));
      const [newest] = (await store.list()).runs;
      expect(newest!.seal?.stamp?.ledger).toBe(1002);
    } finally {
      await served.close();
    }
    // Nothing answers there now.
    const down = await prova('run', '--demo', '--only', 'sep1.toml', '--stamp');
    expect(down.code).toBe(0);
    expect(down.err).toMatch(/couldn’t stamp on testnet: .*Try again with prova stamp/);
    delete process.env.PROVA_STAMP_HORIZON_URL;
    delete process.env.PROVA_STAMP_FRIENDBOT_URL;
  });
});

describe('prova stamp', () => {
  it('puts a signed report on testnet and writes the stamp into it', async () => {
    const fake = fakeHorizon();
    const served = await serveFake(fake);
    Object.assign(process.env, served.env);
    try {
      await prova('run', '--demo', '--only', 'sep1.toml', '--json', 'r.json');
      const r = await prova('stamp', 'r.json');
      expect(r.code).toBe(0);
      expect(r.out).toMatch(
        /✓ Stamped in ledger 1001: https:\/\/stellar\.expert\/explorer\/testnet\/tx\/[0-9a-f]{64}/,
      );
      const file = JSON.parse(readFileSync(join(dir, 'r.json'), 'utf8')) as { stamp: { txHash: string } };
      expect(fake.txs.has(file.stamp.txHash)).toBe(true);
      const checked = await prova('verify', 'r.json');
      expect(checked.code).toBe(0);
      expect(checked.out).toMatch(/✓ Stamped on testnet at 2026-12-18T07:00:\d\dZ, ledger 1001, by G/);

      // A stamp borrowed from another report's transaction.
      await prova('run', '--demo', '--only', 'sep31.happy-path', '--json', 'b.json');
      const borrowed = JSON.parse(readFileSync(join(dir, 'b.json'), 'utf8')) as {
        signature: { digest: string };
      };
      const stampOf = (file as unknown as { stamp: Record<string, unknown> }).stamp;
      writeFileSync(
        join(dir, 'b.json'),
        JSON.stringify({ ...borrowed, stamp: { ...stampOf, digest: borrowed.signature.digest } }),
      );
      const refused = await prova('verify', 'b.json');
      expect(refused.code).toBe(1);
      expect(refused.err).toMatch(/✗ The stamp doesn’t hold: Transaction [0-9a-f]{64} stamps something else/);
      expect((await prova('verify', 'b.json', '--offline')).out).toContain('not checked (--offline)');

      await prova('run', '--demo', '--only', 'sep1.toml', '--json', 'u.json', '--no-sign');
      const unsigned = await prova('stamp', 'u.json');
      expect(unsigned.code).toBe(1);
      expect(unsigned.err).toBe('✗ Only a signed report can be stamped: The report isn’t signed\n');
      expect((await prova('stamp')).code).toBe(2);
    } finally {
      delete process.env.PROVA_STAMP_HORIZON_URL;
      delete process.env.PROVA_STAMP_FRIENDBOT_URL;
      await served.close();
    }
  });
});

describe('your settings and scenarios', () => {
  const write = (path: string, value: unknown) => {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), JSON.stringify(value));
  };

  it('runs with your settings, and keeps them with the run', async () => {
    write('.prova/settings.json', { PROVA_QUOTE_FEE_BPS: '100' });
    const r = await prova('run', '--demo', '--only', 'sep1.toml');
    expect(r.out).toContain('With your settings: PROVA_QUOTE_FEE_BPS=100');
    const [summary] = (await new RunStore(join(dir, '.prova', 'runs')).list()).runs;
    const run = await new RunStore(join(dir, '.prova', 'runs')).get(summary!.id);
    expect(run?.settings).toEqual({ PROVA_QUOTE_FEE_BPS: '100' });
  });

  it('stops at a settings file broken by hand', async () => {
    write('.prova/settings.json', { PROVA_KYC_OUTCOME: 'MAYBE' });
    const r = await prova('run', '--demo');
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/PROVA_KYC_OUTCOME must be one of/);
  });

  it('runs and lists your scenarios, and says which files it left out', async () => {
    write('.prova/scenarios/custom.calm.json', {
      id: 'custom.calm',
      code: 'S1',
      name: 'Nothing happens',
      does: 'runs the anchor as it is',
      expect: 'finishes',
      steps: [],
    });
    write('.prova/scenarios/broken.json', { id: 'x' });
    const listed = await prova('list');
    expect(listed.out.trim().split('\n')).toHaveLength(15);
    expect(listed.err).toMatch(/left out \.prova\/scenarios\/broken\.json/);
    const r = await prova('run', '--demo', '--only', 'custom.calm');
    expect(r.code).toBe(0);
    expect(r.out).toContain('Nothing happens');
  });
});

describe('prova list and init', () => {
  it('lists the 14 scenarios', async () => {
    const r = await prova('list');
    expect(r.code).toBe(0);
    expect(r.out.trim().split('\n')).toHaveLength(14);
  });

  it('writes a starter app once', async () => {
    expect((await prova('init')).code).toBe(0);
    const again = await prova('init');
    expect(again.code).toBe(2);
    expect(again.err).toMatch(/already exists/);
  });
});

describe('the prova command', () => {
  it('runs a freshly scaffolded TypeScript app', async () => {
    await prova('init', 'my-app.ts');
    const bin = fileURLToPath(new URL('../bin/prova.mjs', import.meta.url));
    const r = spawnSync(process.execPath, [bin, 'run', 'my-app.ts', '--only', 'sep1.toml'], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1' },
    });
    expect(r.stderr).toBe('');
    // The starter reads the toml and stops there, so even discovery is refused: it has to be filled in.
    expect(r.stdout).toContain('My remittance app: 0 struck, 1 refused');
    expect(r.stdout).toContain('Read stellar.toml, then never called an endpoint it lists');
    expect(r.status).toBe(1);
  }, 30_000);
});

describe('prova anchor', () => {
  const freePort = () =>
    new Promise<number>((done) => {
      const s = createServer().listen(0, () => {
        const { port } = s.address() as AddressInfo;
        s.close(() => done(port));
      });
    });

  /** Starts an anchor on a free port, hands over its URL, and stops it after. */
  async function started(
    visit: (url: string, port: number) => Promise<void>,
    env: Record<string, string> = {},
  ) {
    let out = '';
    let stop = () => {};
    const port = await freePort();
    const code = main(['anchor', '--port', String(port)], {
      out: (t) => (out += t),
      err: (t) => (out += t),
      cwd: dir,
      colour: false,
      stop: new Promise<void>((done) => (stop = done)),
      env,
    });
    await expect.poll(() => out).toContain('/playground');
    try {
      await visit(`http://localhost:${port}`, port);
    } finally {
      stop();
    }
    return { code: await code, out };
  }
  const signingKey = async (url: string) =>
    /SIGNING_KEY="(\w+)"/.exec(await (await fetch(`${url}/.well-known/stellar.toml`)).text())![1];

  it('answers with keys of its own when it was given none', async () => {
    const r = await started(async (url) => expect(await signingKey(url)).toMatch(/^G/));
    expect(r.code).toBe(0);
    expect(r.out).toContain('throwaway signing key');
  });

  it('keeps the keys in .env', async () => {
    const { out: keys } = await prova('keys');
    writeFileSync(join(dir, '.env'), keys);
    const r = await started(async (url) =>
      expect(await signingKey(url)).toBe(/public: (\w+)/.exec(keys)![1]),
    );
    expect(r.out).not.toContain('throwaway');
  });

  it('says when the port is taken', async () => {
    await started(async (_url, port) => {
      const r = await prova('anchor', '--port', String(port));
      expect([r.code, r.err]).toEqual([2, `prova: Port ${port} is taken: pass another with --port\n`]);
    });
  });

  it('refuses half a set of keys', async () => {
    writeFileSync(join(dir, '.env'), 'PROVA_JWT_SECRET=short\n');
    const r = await prova('anchor');
    expect(r.code).toBe(2);
    expect(r.err).toContain('Run `prova keys` to make one');
  });
});
