import { Networks } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { SEP1_PROBES } from '../src/probe/probes/sep1.ts';
import { runProbes } from '../src/probe/run.ts';
import { HOME, mockAnchor } from './probe-anchor.ts';

const verdicts = (r: Awaited<ReturnType<typeof runProbes>>) =>
  Object.fromEntries([
    ...r.results.map((x) => [x.id, x.verdict]),
    ...r.probe.unchecked.map((x) => [x.id, 'unchecked']),
  ]);

describe('SEP-1 probes', () => {
  it('strike Prova’s own anchor', async () => {
    const { options } = mockAnchor();
    const report = await runProbes(SEP1_PROBES, options);
    expect(verdicts(report)).toEqual({
      'sep1.toml': 'struck',
      'sep1.testnet': 'struck',
      'sep1.fields': 'struck',
      'sep1.cors': 'struck',
    });
    expect(report.probe.network).toBe(Networks.TESTNET);
    expect(report.results[0]!.cited[0]).toMatch(new RegExp(`^GET ${HOME}/.well-known/stellar.toml → 200`));
  });

  it('stop at a toml for another network', async () => {
    const { options } = mockAnchor({ env: { PROVA_NETWORK_PASSPHRASE: 'Test SDF Future Network ; October 2022' } });
    const report = await runProbes(SEP1_PROBES, options);
    expect(verdicts(report)['sep1.testnet']).toBe('refused');
    expect(report.probe.stopped).toMatch(/not Testnet/);
    expect(verdicts(report)['sep1.fields']).toBe('unchecked');
  });

  it('refuse the public network without calling anything else', async () => {
    const toml = `NETWORK_PASSPHRASE="${Networks.PUBLIC}"\nSIGNING_KEY="GA"\n`;
    const { options } = mockAnchor({
      override: { '/.well-known/stellar.toml': () => new Response(toml, { headers: { 'content-type': 'text/plain' } }) },
    });
    const report = await runProbes(SEP1_PROBES, options);
    expect(report.probe.stopped).toMatch(/public network/);
  });

  it('stop when there is no toml', async () => {
    const { options } = mockAnchor({
      override: { '/.well-known/stellar.toml': () => new Response('nope', { status: 404 }) },
    });
    const report = await runProbes(SEP1_PROBES, options);
    expect(verdicts(report)['sep1.toml']).toBe('refused');
    expect(report.probe.stopped).toMatch(/No stellar.toml/);
  });

  it('refuse a toml web wallets can’t read, or that sends tokens over http', async () => {
    const toml = [
      `NETWORK_PASSPHRASE="${Networks.TESTNET}"`,
      'SIGNING_KEY="GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"',
      'WEB_AUTH_ENDPOINT="http://acme.prova.test/auth"',
      'KYC_SERVER="https://acme.prova.test/sep12"',
      '',
    ].join('\n');
    const { options } = mockAnchor({ override: { '/.well-known/stellar.toml': () => new Response(toml) } });
    const report = await runProbes(SEP1_PROBES, options);
    const fields = report.results.find((r) => r.id === 'sep1.fields')!;
    expect(fields.verdict).toBe('refused');
    expect(fields.reason).toMatch(/no DIRECT_PAYMENT_SERVER/);
    expect(fields.reason).toMatch(/WEB_AUTH_ENDPOINT is not https/);
    expect(verdicts(report)['sep1.cors']).toBe('refused');
  });
});
