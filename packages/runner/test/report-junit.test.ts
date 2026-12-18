import { beforeAll, describe, expect, it } from 'vitest';
import { demoApp } from '../src/demo/app.ts';
import { toJunit } from '../src/report/junit.ts';
import { runApp } from '../src/suite.ts';
import type { RunReport } from '../src/types.ts';

let report: RunReport;
beforeAll(async () => {
  report = await runApp(demoApp(), { only: ['sep1.toml', 'sep10.jwt-expires'] });
});

describe('toJunit', () => {
  it('is one test per scenario, with a failure where it was refused', () => {
    const xml = toJunit(report);
    expect(xml).toMatch(
      /^<\?xml version="1.0" encoding="UTF-8"\?>\n<testsuites name="prova" tests="2" failures="1" errors="0" time="\d+\.\d{3}">/,
    );
    expect(xml).toContain('<testsuite name="Prova demo remittance app" timestamp="');
    expect(xml).toMatch(
      /<testcase classname="prova\.sep1\.toml" name="[^"]+ · stellar\.toml served" time="[\d.]+"\/>/,
    );
    expect(xml.match(/<failure type="refused"/g)).toHaveLength(1);
    expect(xml).toContain('A good app: ');
  });

  it('survives anything an app can put in a message', () => {
    const [r] = report.results;
    const odd = 'a <b> & "c" \u0000\u001b[31m \ud800 é 🙂\nnext';
    const xml = toJunit({ ...report, app: odd, results: [{ ...r!, verdict: 'refused', reason: odd }] });
    expect(xml).toContain('a &lt;b&gt; &amp; &quot;c&quot; \ufffd\ufffd[31m \ufffd é 🙂');
    // eslint-disable-next-line no-control-regex
    expect(xml).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
  });
});
