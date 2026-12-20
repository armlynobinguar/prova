import { beforeAll, describe, expect, it } from 'vitest';
import { demoApp } from '../src/demo/app.ts';
import { esc, toHtml } from '../src/report/html.ts';
import { runApp } from '../src/suite.ts';
import type { AppUnderTest, RunReport } from '../src/types.ts';

let report: RunReport;
let html: string;
beforeAll(async () => {
  report = await runApp(demoApp());
  html = toHtml(report);
});

describe('toHtml', () => {
  it('says who signed it and how to check, when it was signed', () => {
    expect(html).not.toContain('aria-label="Signature"');
    const signer = `G${'A'.repeat(55)}`;
    const signed = toHtml(report, { seal: { signer, digest: 'ab'.repeat(32), file: 'prova.json' } });
    expect(signed).toContain('aria-label="Signature"');
    expect(signed).toContain(`npx useprova verify prova.json --signer ${signer}`);
    expect(signed).toContain(`sha256 <code>${'ab'.repeat(32)}</code>`);
    expect(signed).not.toContain('Stamped on');
    const stamped = toHtml(report, {
      seal: {
        signer,
        digest: 'ab'.repeat(32),
        file: 'prova.json',
        stamp: { ledger: 7, explorer: 'https://x.test/tx/1' },
      },
    });
    expect(stamped).toContain('Stamped on the Stellar testnet in ledger 7: <a href="https://x.test/tx/1">');
  });

  it('is one self-contained page with the totals and the stamp', () => {
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).not.toContain('<script');
    expect(html).toContain('<small>12/14 scenarios</small>');
    expect(html).toContain('class="stamp refused"');
  });

  it('lists every scenario under its group, refused ones open', () => {
    for (const r of report.results) expect(html).toContain(`<details id="${r.id}"`);
    expect(html).toContain('<details id="sep10.jwt-expires" open>');
    expect(html).toContain('<details id="sep1.toml">');
    expect(html).toContain('<h2>Payments · SEP-31</h2>');
  });

  it('shows the evidence: calls, steps, callbacks and notes', () => {
    expect(html).toContain('Calls your app made');
    expect(html).toContain('Tokens last 60 s');
    expect(html).toContain('Callbacks the anchor sent');
    expect(html).toContain('The session expired. Please log in again.');
  });

  it('escapes everything the app put in', async () => {
    expect(esc(`<img src=x onerror="a('b')">`)).toBe('&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;');
    const rude: AppUnderTest = {
      name: '<script>alert(1)</script>',
      async run(ctx) {
        ctx.note('told-user', '<b>hi</b>');
      },
    };
    const page = toHtml(await runApp(rude, { only: ['sep1.toml'] }));
    expect(page).not.toContain('<script>');
    expect(page).not.toContain('<b>hi</b>');
    expect(page).toContain('&lt;b&gt;hi&lt;/b&gt;');
  });
});
