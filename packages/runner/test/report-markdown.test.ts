import { beforeAll, describe, expect, it } from 'vitest';
import { demoApp } from '../src/demo/app.ts';
import { toMarkdown } from '../src/report/markdown.ts';
import { runApp } from '../src/suite.ts';
import type { RunReport } from '../src/types.ts';

let report: RunReport;
beforeAll(async () => {
  report = await runApp(demoApp());
});

describe('toMarkdown', () => {
  it('links the stamp, when there is one', async () => {
    const md = toMarkdown(await runApp(demoApp(), { only: ['sep1.toml'] }), {
      seal: {
        signer: 'GX',
        digest: 'cd'.repeat(32),
        file: 'prova.json',
        stamp: { ledger: 9, explorer: 'https://x.test/tx' },
      },
    });
    expect(md).toContain('· [stamped on testnet](https://x.test/tx) in ledger 9 ·');
  });

  it('ends with who signed it, when it was signed', async () => {
    const signer = `G${'A'.repeat(55)}`;
    const md = toMarkdown(await runApp(demoApp(), { only: ['sep1.toml'] }), {
      seal: { signer, digest: 'cd'.repeat(32), file: 'prova.json' },
    });
    expect(md.trimEnd().split('\n').at(-1)).toBe(
      `Signed by \`${signer}\` · sha256 \`${'cd'.repeat(8)}…\` · check it with \`npx useprova verify prova.json --signer ${signer}\``,
    );
  });

  it('leads with what was refused and why, and folds the rest', () => {
    const md = toMarkdown(report);
    expect(md).toMatch(/^### ✗ Prova: 2 of 14 scenarios refused\n/);
    expect(md).toMatch(/\| \*\*S10\*\* JWT expires mid-flow \| \S/);
    expect(md).toContain('<summary>12 struck</summary>');
    expect(md.indexOf('| Refused | Why |')).toBeLessThan(md.indexOf('<details>'));
  });

  it('says so in one line when everything was struck', () => {
    const results = report.results.filter((r) => r.verdict === 'struck');
    const md = toMarkdown({ ...report, refused: 0, results });
    expect(md).toMatch(/^### ✓ Prova: all 12 scenarios struck\n/);
    expect(md).not.toContain('| Why |');
  });

  it('keeps an app’s own words from mentioning, linking or breaking the table', () => {
    const [r] = report.results;
    const reason = 'a | b\n\n# @octocat see #12 <img src=x> [x](https://evil.example) `code`';
    const md = toMarkdown({ ...report, refused: 1, results: [{ ...r!, verdict: 'refused', reason }] });
    const row = md.split('\n').find((l) => l.includes('octocat'))!;
    expect(row).toMatch(/^\| .* \|$/);
    expect(row.replaceAll('\\|', '').match(/\|/g)).toHaveLength(3);
    expect(md).not.toMatch(/@octocat|#12|<img|https:\/\/evil|\]\(/);
  });

  it('never outgrows a GitHub comment', () => {
    const [r] = report.results;
    const many = Array.from({ length: 400 }, () => ({
      ...r!,
      verdict: 'refused' as const,
      cited: ['x'.repeat(400)],
    }));
    const md = toMarkdown({ ...report, refused: 400, results: many });
    expect(md.length).toBeLessThan(65_536);
    expect(md).toContain('The whole story is in the HTML report.');
  });
});
