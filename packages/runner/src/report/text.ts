import type { RunReport, ScenarioResult } from '../types.ts';

/** Colour codes, or none when the output isn't a terminal or NO_COLOR is set. */
export interface Paint {
  lime(s: string): string;
  coral(s: string): string;
  dim(s: string): string;
  bold(s: string): string;
}

const wrap = (open: string) => (s: string) => `\x1b[${open}m${s}\x1b[0m`;
export const COLOURS: Paint = {
  lime: wrap('38;5;191'),
  coral: wrap('38;5;203'),
  dim: wrap('2'),
  bold: wrap('1'),
};
export const PLAIN: Paint = { lime: (s) => s, coral: (s) => s, dim: (s) => s, bold: (s) => s };

/** One line per scenario, as it finishes: "✓ struck   S10  JWT expires mid-flow". */
export function resultLine(r: ScenarioResult, paint: Paint = PLAIN): string {
  const mark = r.verdict === 'struck' ? paint.lime('✓ struck ') : paint.coral('✗ refused');
  return `${mark}  ${paint.dim(r.code.padEnd(4))} ${r.name}`;
}

/** Every refusal, with what a good app does, why it was refused and the evidence. */
export function refusals(report: RunReport, paint: Paint = PLAIN): string {
  return report.results
    .filter((r) => r.verdict === 'refused')
    .map((r) =>
      [
        `${paint.coral('✗')} ${paint.bold(`${r.code} · ${r.name}`)} ${paint.dim(r.id)}`,
        `  Anchor: ${r.does}`,
        `  A good app: ${r.expect}`,
        `  Refused: ${r.reason}`,
        ...r.cited.map((line) => paint.dim(`    ${line}`)),
      ].join('\n'),
    )
    .join('\n\n');
}

/** The last line: "12 struck, 2 refused in 0.3 s". */
export function totals(report: RunReport, paint: Paint = PLAIN): string {
  const n = report.results.length;
  const counts = [
    paint.lime(`${report.struck} struck`),
    report.refused > 0 ? paint.coral(`${report.refused} refused`) : `${report.refused} refused`,
  ].join(', ');
  return `${paint.bold(report.app)}: ${counts} of ${n} scenario${n === 1 ? '' : 's'} in ${(report.durationMs / 1000).toFixed(1)} s`;
}
