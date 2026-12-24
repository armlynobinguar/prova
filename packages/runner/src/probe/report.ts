import { PLAIN, type Paint } from '../report/text.ts';
import type { ScenarioResult } from '../types.ts';
import type { ProbeReport, Unchecked } from './types.ts';

/** One line per probe as it finishes: "✓ struck   A10  Refuses an expired challenge". */
export function probeLine(
  r: ScenarioResult | Unchecked,
  verdict: 'struck' | 'refused' | 'unchecked',
  paint: Paint = PLAIN,
): string {
  const mark =
    verdict === 'struck'
      ? paint.lime('✓ struck   ')
      : verdict === 'refused'
        ? paint.coral('✗ refused  ')
        : paint.dim('· unchecked');
  const tail = verdict === 'unchecked' ? paint.dim(` (${r.reason})`) : '';
  return `${mark}  ${paint.dim(r.code.padEnd(4))} ${r.name}${tail}`;
}

/** Every refusal, with what Prova sent, what a compliant anchor does, and the evidence. */
export function probeRefusals(report: ProbeReport, paint: Paint = PLAIN): string {
  return report.results
    .filter((r) => r.verdict === 'refused')
    .map((r) =>
      [
        `${paint.coral('✗')} ${paint.bold(`${r.code} · ${r.name}`)} ${paint.dim(r.id)}`,
        `  Prova: ${r.does}`,
        `  A compliant anchor: ${r.expect}`,
        `  Refused: ${r.reason}`,
        ...r.cited.map((line) => paint.dim(`    ${line}`)),
      ].join('\n'),
    )
    .join('\n\n');
}

/** The last line: "anchor.example on Testnet: 30 struck, 2 refused, 6 unchecked of 38 probes in 4.2 s". */
export function probeTotals(report: ProbeReport, paint: Paint = PLAIN): string {
  const n = report.results.length + report.probe.unchecked.length;
  const counts = [
    paint.lime(`${report.struck} struck`),
    report.refused > 0 ? paint.coral(`${report.refused} refused`) : `${report.refused} refused`,
    `${report.probe.unchecked.length} unchecked`,
  ].join(', ');
  return `${paint.bold(report.app)}: ${counts} of ${n} probes in ${(report.durationMs / 1000).toFixed(1)} s`;
}

const XML: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
// XML 1.0 can't hold these at all, not even escaped.
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|\p{Surrogate}/gu;
const esc = (s: string) => s.replace(FORBIDDEN, '\ufffd').replace(/[&<>"']/g, (c) => XML[c]!);
const seconds = (ms: number) => (ms / 1000).toFixed(3);

/** The probe run as JUnit XML: a probe is a test, a refusal a failure, an unchecked probe skipped. */
export function probeJunit(report: ProbeReport): string {
  const name = (r: { id: string; code: string; name: string }) =>
    `classname="prova.probe.${esc(r.id)}" name="${esc(`${r.code} · ${r.name}`)}"`;
  const cases = [
    ...report.results.map((r) => {
      const open = `    <testcase ${name(r)} time="${seconds(r.durationMs)}"`;
      if (r.verdict === 'struck') return `${open}/>`;
      const why = [
        `Prova: ${r.does}`,
        `A compliant anchor: ${r.expect}`,
        `Refused: ${r.reason}`,
        ...r.cited,
      ].join('\n');
      return `${open}>\n      <failure type="refused" message="${esc(r.reason)}">${esc(why)}</failure>\n    </testcase>`;
    }),
    ...report.probe.unchecked.map(
      (u) =>
        `    <testcase ${name(u)} time="0.000">\n      <skipped message="${esc(u.reason)}"/>\n    </testcase>`,
    ),
  ];
  const totals = `tests="${cases.length}" failures="${report.refused}" errors="0" skipped="${report.probe.unchecked.length}" time="${seconds(report.durationMs)}"`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="prova-probe" ${totals}>
  <testsuite name="${esc(report.app)}" timestamp="${esc(report.startedAt.replace(/\.\d+Z$/, 'Z'))}" ${totals}>
${cases.join('\n')}
  </testsuite>
</testsuites>
`;
}

const ZERO_WIDTH = '\u200b';

/** Text from the anchor, safe on one line of Markdown: no markup, mentions or links. */
function md(s: string, max = 300): string {
  const line = s.replace(/\s+/g, ' ').trim();
  const short = line.length > max ? `${line.slice(0, max - 1)}…` : line;
  return short
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/[\\`*_{}[\]()|~!>]/g, '\\$&')
    .replace(/[@#]/g, `$&${ZERO_WIDTH}`)
    .replace(/:\/\//g, `:${ZERO_WIDTH}//`);
}

/** The probe run as Markdown, for a pull request or a job summary: refusals first, the rest folded. */
export function probeMarkdown(
  report: ProbeReport,
  o: { seal?: { signer: string; digest: string; file: string } } = {},
): string {
  const refused = report.results.filter((r) => r.verdict === 'refused');
  const struck = report.results.filter((r) => r.verdict === 'struck');
  const left = report.probe.unchecked;
  const domain = md(report.probe.homeDomain, 100);
  const parts = [
    refused.length === 0
      ? `### ✓ Prova probe: ${domain} struck all ${struck.length} probes it could check`
      : `### ✗ Prova probe: ${domain} refused ${refused.length} of ${report.results.length} probes`,
    `Reverse mode, against the anchor’s Testnet deployment. ${report.struck} struck, ${report.refused} refused, ${left.length} unchecked in ${(report.durationMs / 1000).toFixed(1)} s.`,
  ];
  if (report.probe.stopped) parts.push(`**Stopped early:** ${md(report.probe.stopped)}`);
  if (refused.length) {
    const rows = refused.map((r) => `| **${md(r.code)}** ${md(r.name)} | ${md(r.reason)} |`);
    const detail = refused.map((r) =>
      [
        `**${md(`${r.code} · ${r.name}`)}** (${md(r.id)})`,
        '',
        `- Prova: ${md(r.does)}`,
        `- A compliant anchor: ${md(r.expect)}`,
        ...r.cited.map((c) => `- ${md(c)}`),
      ].join('\n'),
    );
    parts.push(
      ['| Refused | Why |', '| --- | --- |', ...rows].join('\n'),
      `<details><summary>What Prova sent, and what a compliant anchor does</summary>\n\n${detail.join('\n\n')}\n\n</details>`,
    );
  }
  if (left.length)
    parts.push(
      `<details><summary>${left.length} unchecked</summary>\n\n${left.map((u) => `- ${md(u.code)} ${md(u.name)}: ${md(u.reason)}`).join('\n')}\n\n</details>`,
    );
  if (struck.length)
    parts.push(
      `<details><summary>${struck.length} struck</summary>\n\n${struck.map((r) => `- ${md(r.code)} ${md(r.name)}`).join('\n')}\n\n</details>`,
    );
  if (o.seal)
    parts.push(
      `Signed by \`${o.seal.signer}\` · sha256 \`${o.seal.digest.slice(0, 16)}…\` · check it with \`npx useprova verify ${md(o.seal.file)} --signer ${o.seal.signer}\``,
    );
  return `${parts.join('\n\n')}\n`;
}
