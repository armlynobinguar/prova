import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { main } from '../src/cli/main.ts';
import { verifySigned } from '../src/sign/signature.ts';
import { mockAnchor } from './probe-anchor.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'prova-probe-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function prova(fetch: typeof globalThis.fetch | undefined, ...args: string[]) {
  let out = '';
  let err = '';
  const code = await main(args, {
    out: (t) => (out += t),
    err: (t) => (err += t),
    cwd: dir,
    colour: false,
    env: {},
    ...(fetch ? { fetch } : {}),
  });
  return { code, out, err };
}

describe('prova probe', () => {
  it('probes an anchor, writes every report signed, and keeps the run', async () => {
    const { options } = mockAnchor();
    const files = ['--json', 'p.json', '--html', 'p.html', '--junit', 'p.xml', '--markdown', 'p.md'];
    const r = await prova(options.fetch, 'probe', 'acme.prova.test', '--callback-wait', '0', ...files);
    expect(r.err).toBe('');
    expect(r.out).toContain('Probing acme.prova.test on Testnet');
    expect(r.out).toMatch(/✓ struck\s+A1\s+Hands out a well-formed challenge/);
    expect(r.out).toMatch(/· unchecked\s+A10/);
    expect(r.out).toMatch(/acme\.prova\.test on Testnet: \d+ struck, 0 refused/);
    expect(r.code).toBe(0);
    const json = JSON.parse(readFileSync(join(dir, 'p.json'), 'utf8'));
    expect(verifySigned(json).ok).toBe(true);
    expect(json.probe.homeDomain).toBe('acme.prova.test');
    expect(readFileSync(join(dir, 'p.html'), 'utf8')).toContain('Reverse mode');
    expect(readFileSync(join(dir, 'p.xml'), 'utf8')).toContain('<skipped');
    expect(readFileSync(join(dir, 'p.md'), 'utf8')).toContain('npx useprova verify p.json');
    const runs = readdirSync(join(dir, '.prova', 'runs')).filter((f) => f.endsWith('.json'));
    expect(runs).toHaveLength(1);
    const verified = await prova(undefined, 'verify', 'p.json');
    expect(verified.code).toBe(0);
  });

  it('exits 1 when the anchor refuses something, and says what', async () => {
    const { options } = mockAnchor({ anyToken: true });
    const r = await prova(options.fetch, 'probe', 'acme.prova.test', '--no-save', '--only', 'sep10');
    expect(r.code).toBe(1);
    expect(r.out).toContain('A12 · Refuses an altered token');
    expect(r.out).toContain('A compliant anchor:');
  });

  it('exits 2 and stops at a toml off Testnet', async () => {
    const { options } = mockAnchor({
      env: { PROVA_NETWORK_PASSPHRASE: 'Test SDF Future Network ; October 2022' },
    });
    const r = await prova(options.fetch, 'probe', 'acme.prova.test', '--no-save');
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/stopped: .*not Testnet/);
  });

  it('refuses plain http off this machine before sending anything', async () => {
    const r = await prova(undefined, 'probe', 'http://anchor.example.com');
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/https only/);
  });

  it('refuses a callback URL over plain http', async () => {
    const r = await prova(
      undefined,
      'probe',
      'anchor.example.com',
      '--callback-url',
      'http://tunnel.example/cb',
    );
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/--callback-url must be an https URL/);
  });
});
