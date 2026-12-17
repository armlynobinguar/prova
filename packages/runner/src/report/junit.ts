import type { RunReport, ScenarioResult } from '../types.ts';

const XML: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
// XML 1.0 can't hold these at all, not even escaped: one in a message would make the file unreadable.
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|\p{Surrogate}/gu;
const esc = (s: string) => s.replace(FORBIDDEN, '\ufffd').replace(/[&<>"']/g, (c) => XML[c]!);
const seconds = (ms: number) => (ms / 1000).toFixed(3);

function testcase(r: ScenarioResult): string {
  const open = `    <testcase classname="prova.${esc(r.id)}" name="${esc(`${r.code} · ${r.name}`)}" time="${seconds(r.durationMs)}"`;
  if (r.verdict === 'struck') return `${open}/>`;
  const why = [`Anchor: ${r.does}`, `A good app: ${r.expect}`, `Refused: ${r.reason}`, ...r.cited].join('\n');
  return `${open}>
      <failure type="refused" message="${esc(r.reason)}">${esc(why)}</failure>
    </testcase>`;
}

/** The report as JUnit XML, which most CI tools show as test results: a scenario is a test, a refusal a failure. */
export function toJunit(report: RunReport): string {
  const totals = `tests="${report.results.length}" failures="${report.refused}" errors="0" time="${seconds(report.durationMs)}"`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="prova" ${totals}>
  <testsuite name="${esc(report.app)}" timestamp="${esc(report.startedAt.replace(/\.\d+Z$/, 'Z'))}" ${totals}>
${report.results.map(testcase).join('\n')}
  </testsuite>
</testsuites>
`;
}
