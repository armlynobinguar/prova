import type { HtmlSeal } from './html.ts';
import type { RunReport, ScenarioResult } from '../types.ts';

/** GitHub refuses a comment over 65,536 characters. */
const MAX = 60_000;
const ZERO_WIDTH = '\u200b';

/**
 * Text as it reads, on one line. Some of it comes from the app under test, so
 * it can't start markup, close a table cell, mention anyone or link an issue.
 */
function text(s: string, max = 300): string {
  const line = s.replace(/\s+/g, ' ').trim();
  const short = line.length > max ? `${line.slice(0, max - 1)}…` : line;
  return short
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/[\\`*_{}[\]()|~!>]/g, '\\$&')
    .replace(/[@#]/g, `$&${ZERO_WIDTH}`)
    .replace(/:\/\//g, `:${ZERO_WIDTH}//`);
}

const refusal = (r: ScenarioResult) =>
  [
    `**${text(`${r.code} · ${r.name}`)}** (${text(r.id)})`,
    '',
    `- The anchor ${text(r.does)}`,
    `- A good app ${text(r.expect)}`,
    ...r.cited.map((line) => `- ${text(line)}`),
  ].join('\n');

/** The report as Markdown, for a pull request comment or a job summary: what was refused first, the rest folded. */
export function toMarkdown(report: RunReport, o: { seal?: HtmlSeal } = {}): string {
  const refused = report.results.filter((r) => r.verdict === 'refused');
  const struck = report.results.filter((r) => r.verdict === 'struck');
  const n = report.results.length;
  const parts = [
    refused.length === 0
      ? `### ✓ Prova: all ${n} scenarios struck`
      : `### ✗ Prova: ${refused.length} of ${n} scenarios refused`,
    `${text(report.app, 100)}, against a mock Stellar anchor that fails on purpose. ${report.struck} struck, ${report.refused} refused in ${(report.durationMs / 1000).toFixed(1)} s.`,
  ];
  if (refused.length > 0) {
    parts.push(
      [
        '| Refused | Why |',
        '| --- | --- |',
        ...refused.map((r) => `| **${text(r.code)}** ${text(r.name)} | ${text(r.reason)} |`),
      ].join('\n'),
      `<details><summary>What happened, and what a good app does</summary>\n\n${refused.map(refusal).join('\n\n')}\n\n</details>`,
    );
  }
  if (struck.length > 0)
    parts.push(
      `<details><summary>${struck.length} struck</summary>\n\n${struck.map((r) => `- ${text(r.code)} ${text(r.name)}`).join('\n')}\n\n</details>`,
    );
  if (o.seal)
    parts.push(
      `Signed by \`${o.seal.signer}\` · sha256 \`${o.seal.digest.slice(0, 16)}…\`${o.seal.stamp ? ` · [stamped on testnet](${o.seal.stamp.explorer}) in ledger ${o.seal.stamp.ledger}` : ''} · check it with \`npx useprova verify ${text(o.seal.file)} --signer ${o.seal.signer}\``,
    );
  const whole = `${parts.join('\n\n')}\n`;
  // Without the folded parts when they don't fit, so what is left is never cut in the middle of one.
  const short = parts.filter((p) => !p.startsWith('<details>')).join('\n\n');
  return whole.length <= MAX ? whole : `${short.slice(0, MAX)}\n\nThe whole story is in the HTML report.\n`;
}
