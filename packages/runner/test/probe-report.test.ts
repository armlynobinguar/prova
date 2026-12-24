import { beforeAll, describe, expect, it } from 'vitest';
import { probeHtml } from '../src/probe/html.ts';
import { PROBES } from '../src/probe/probes/index.ts';
import { probeJunit, probeLine, probeMarkdown, probeRefusals, probeTotals } from '../src/probe/report.ts';
import { runProbes } from '../src/probe/run.ts';
import type { ProbeReport } from '../src/probe/types.ts';
import { mockAnchor } from './probe-anchor.ts';

let report: ProbeReport;
beforeAll(async () => {
  const { options } = mockAnchor({ frozen: true });
  report = await runProbes(PROBES, { ...options, inbox: null });
});

describe('probe reports', () => {
  it('print a line per probe and the totals', () => {
    const r = report.results.find((x) => x.id === 'sep38.expired')!;
    expect(probeLine(r, 'refused')).toMatch(/✗ refused\s+Q7\s+Refuses a quote after it expires/);
    const u = report.probe.unchecked[0]!;
    expect(probeLine(u, 'unchecked')).toContain(u.reason);
    expect(probeTotals(report)).toMatch(
      /acme\.prova\.test on Testnet: \d+ struck, \d+ refused, \d+ unchecked of 38 probes/,
    );
    expect(probeRefusals(report)).toContain('A compliant anchor:');
  });

  it('write JUnit with refusals as failures and unchecked probes skipped', () => {
    const xml = probeJunit(report);
    expect(xml).toContain('<failure type="refused"');
    expect(xml).toContain('<skipped message=');
    expect(xml).toContain(`failures="${report.refused}"`);
  });

  it('write Markdown that leads with the refusals', () => {
    const text = probeMarkdown(report, {
      seal: { signer: 'GABC', digest: 'f'.repeat(64), file: 'probe.json' },
    });
    expect(text).toMatch(/^### ✗ Prova probe: acme\.prova\.test refused/);
    expect(text).toContain('unchecked</summary>');
    expect(text).toContain('npx useprova verify probe.json --signer GABC');
  });

  it('write one HTML page with every probe and its requests', () => {
    const html = probeHtml(report);
    expect(html).toContain('Reverse mode · anchor probe');
    expect(html).toContain('id="sep38.expired"');
    expect(html).toContain('class="chip unchecked"');
    expect(html).toContain('<h3>Requests</h3>');
    expect(html).not.toContain('<script');
  });
});
