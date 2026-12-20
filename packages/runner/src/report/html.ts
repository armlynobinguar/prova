import type { Evidence, RunReport, ScenarioResult } from '../types.ts';

const HTML: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Everything in a report comes from a run, some of it from the app under test: escape all of it. */
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => HTML[c]!);

/** The mark, inline: a report is one file with nothing beside it. packages/brand/test checks it against the original. */
const MARK = `<svg width="28" height="28" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#0b1716"/><circle cx="32" cy="32" r="21" fill="none" stroke="#d7ff3a" stroke-width="3"/><circle cx="32" cy="32" r="15" fill="none" stroke="#d7ff3a" stroke-width="1.5" stroke-dasharray="2 3"/><path d="M26 42V22h8.5a6.5 6.5 0 0 1 0 13H26" fill="none" stroke="#d7ff3a" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="45" cy="45" r="5" fill="#ff6a4d"/></svg>`;

const CSS = `
:root{--ink:#0b1716;--panel:#10201e;--line:#1e3330;--text:#e6efec;--muted:#8fa39e;--lime:#d7ff3a;--coral:#ff6a4d}
*{box-sizing:border-box}
body{margin:0;background:var(--ink);color:var(--text);font:15px/1.55 Geist,system-ui,-apple-system,'Segoe UI',sans-serif}
main{max-width:1080px;margin:0 auto;padding:32px 24px 96px}
.home{display:inline-flex;align-items:center;gap:10px;margin-bottom:36px;font:600 24px Newsreader,Georgia,serif;text-decoration:none}
h1,h2,.stamp{font-family:Newsreader,Georgia,serif;font-weight:600;letter-spacing:-.01em}
h1{font-size:44px;line-height:1.1;margin:6px 0 8px}
h2{font-size:24px;margin:48px 0 12px}
.eyebrow{font:500 12px/1 'Geist Mono',ui-monospace,Menlo,Consolas,monospace;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
.head{display:flex;gap:32px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap}
.meta{color:var(--muted);margin:0}
.stamp{flex:none;border:3px solid;border-radius:12px;padding:14px 22px;font-size:30px;transform:rotate(-4deg);text-align:center}
.stamp small{display:block;font:500 11px/1.4 'Geist Mono',ui-monospace,monospace;letter-spacing:.12em}
.stamp.struck{color:var(--lime);border-color:var(--lime)}
.stamp.refused{color:var(--coral);border-color:var(--coral)}
.counts{display:flex;gap:12px;margin:28px 0 0}
.count{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 20px;min-width:140px}
.count b{display:block;font-size:30px;font-family:Newsreader,Georgia,serif}
.count.struck b{color:var(--lime)}.count.refused b{color:var(--coral)}
details{background:var(--panel);border:1px solid var(--line);border-radius:12px;margin:10px 0}
summary{cursor:pointer;display:flex;gap:14px;align-items:center;padding:14px 18px;list-style:none}
summary::-webkit-details-marker{display:none}
summary .code{font:500 12px 'Geist Mono',ui-monospace,monospace;color:var(--muted);width:34px}
summary .name{font-weight:600}
summary .why{color:var(--muted);margin-left:auto;text-align:right;max-width:52%}
details[open] summary .why{display:none}
.chip{font:600 11px/1 'Geist Mono',ui-monospace,monospace;letter-spacing:.06em;text-transform:uppercase;border-radius:999px;padding:7px 10px;flex:none}
.chip.struck{background:var(--lime);color:var(--ink)}.chip.refused{background:var(--coral);color:var(--ink)}
.body{border-top:1px solid var(--line);padding:16px 18px 20px}
.body dl{display:grid;grid-template-columns:120px 1fr;gap:6px 16px;margin:0 0 16px}
.body dt{color:var(--muted)}.body dd{margin:0}
.reason{font-size:17px;margin:0 0 12px}
.cited{margin:0 0 18px;padding:12px 16px;background:var(--ink);border-radius:8px;border-left:3px solid var(--line)}
.cited li,td,th{font:13px/1.6 'Geist Mono',ui-monospace,Menlo,Consolas,monospace}
.cited ul{margin:0;padding-left:18px}
h3{font-size:13px;margin:18px 0 6px;color:var(--muted);text-transform:uppercase;letter-spacing:.08em}
.scroll{overflow-x:auto}
table{border-collapse:collapse;width:100%}
th{text-align:left;color:var(--muted);font-weight:500}
td,th{padding:5px 10px 5px 0;border-bottom:1px solid var(--line);white-space:nowrap}
td.path{white-space:normal;word-break:break-all}
.ok{color:var(--lime)}.bad{color:var(--coral)}
footer{margin-top:64px;color:var(--muted);font-size:13px}
.seal{margin-top:48px;padding:16px 18px;border:1px solid var(--line);border-radius:10px;font-size:13px}
.seal p{margin:6px 0 0;overflow-wrap:anywhere}
.seal code{font-family:'Geist Mono',ui-monospace,monospace;font-size:12px}
a{color:inherit}
@media (max-width:640px){main{padding:32px 16px}h1{font-size:32px}summary{flex-wrap:wrap}summary .why{margin:0;max-width:none;text-align:left;flex-basis:100%}.body dl{grid-template-columns:1fr}}
@media print{:root{--ink:#fff;--panel:#fff;--line:#c9d2cf;--text:#111;--muted:#4d5c58;--lime:#4b6300;--coral:#b03015}.chip{color:#fff!important}details{break-inside:avoid}details>.body{display:block}}
`;

const clock = (ms: number) => `+${(ms / 1000).toFixed(1)} s`;

function evidenceTables(ev: Evidence): string {
  const t0 = Math.min(...[...ev.calls, ...ev.steps, ...ev.notes, ...ev.callbacks].map((x) => x.at), Infinity);
  const at = (t: number) => clock(Number.isFinite(t0) ? t - t0 : 0);
  const parts: string[] = [];
  if (ev.calls.length) {
    parts.push(`<h3>Calls your app made (${ev.calls.length})</h3><div class="scroll"><table>
<tr><th>When</th><th>Request</th><th>Path</th><th>Status</th><th>SEP</th></tr>
${ev.calls
  .map(
    (c) =>
      `<tr><td>${at(c.at)}</td><td>${esc(c.method)}</td><td class="path">${esc(c.path + c.query)}</td><td class="${c.status >= 400 ? 'bad' : 'ok'}">${c.status}</td><td>${esc(c.sep)}</td></tr>`,
  )
  .join('\n')}
</table></div>`);
  }
  if (ev.steps.length) {
    parts.push(`<h3>Scenario steps that fired</h3><div class="scroll"><table>
${ev.steps
  .map(
    (s) =>
      `<tr><td>${at(s.at)}</td><td>${esc(s.step)}</td><td>${esc(s.trigger)}</td><td class="path">${esc(s.did.join(', ') || 'no change')}</td></tr>`,
  )
  .join('\n')}
</table></div>`);
  }
  if (ev.callbacks.length) {
    parts.push(`<h3>Callbacks the anchor sent (${ev.callbacks.length})</h3><div class="scroll"><table>
${ev.callbacks
  .map(
    (c) =>
      `<tr><td>${at(c.at)}</td><td>${esc(c.event)}</td><td class="path">${esc(c.url)}</td><td class="${c.responseStatus && c.responseStatus < 400 ? 'ok' : 'bad'}">${esc(c.responseStatus ?? c.error ?? 'no answer')}</td></tr>`,
  )
  .join('\n')}
</table></div>`);
  }
  if (ev.notes.length) {
    parts.push(`<h3>What the app said it did</h3><div class="scroll"><table>
${ev.notes.map((n) => `<tr><td>${at(n.at)}</td><td>${esc(n.kind)}</td><td class="path">${esc(n.detail)}</td></tr>`).join('\n')}
</table></div>`);
  }
  return parts.join('\n');
}

function scenarioCard(r: ScenarioResult): string {
  return `<details id="${esc(r.id)}"${r.verdict === 'refused' ? ' open' : ''}>
<summary><span class="chip ${r.verdict}">${r.verdict}</span><span class="code">${esc(r.code)}</span><span class="name">${esc(r.name)}</span><span class="why">${esc(r.reason)}</span></summary>
<div class="body">
<p class="reason">${esc(r.reason)}</p>
<dl><dt>The anchor</dt><dd>${esc(r.does)}</dd><dt>A good app</dt><dd>${esc(r.expect)}</dd><dt>Time</dt><dd>${r.durationMs} ms real, ${(r.virtualMs / 1000).toFixed(1)} s simulated</dd></dl>
<div class="cited"><ul>${r.cited.map((line) => `<li>${esc(line)}</li>`).join('')}</ul></div>
${evidenceTables(r.evidence)}
</div>
</details>`;
}

/** The report as one self-contained HTML page: nothing to host, nothing to install. */
/** Who signed what the page shows, and where the signed file is, to check it with `prova verify`. */
export interface HtmlSeal {
  signer: string;
  digest: string;
  /** The signed JSON report or kept run, as the reader would name it. */
  file: string;
  /** Where its digest was stamped on testnet, when it was. */
  stamp?: { ledger: number; explorer: string };
}

function sealBlock(seal: HtmlSeal | undefined): string {
  if (!seal) return '';
  return `<section class="seal" aria-label="Signature">
<div class="eyebrow">Signed</div>
<p>By <code>${esc(seal.signer)}</code></p>
<p>sha256 <code>${esc(seal.digest)}</code></p>
${seal.stamp ? `<p>Stamped on the Stellar testnet in ledger ${seal.stamp.ledger}: <a href="${esc(seal.stamp.explorer)}">see the transaction</a></p>\n` : ''}<p>Check that nothing was changed: <code>npx useprova verify ${esc(seal.file)} --signer ${esc(seal.signer)}</code></p>
</section>`;
}

export function toHtml(report: RunReport, o: { seal?: HtmlSeal } = {}): string {
  const verdict = report.refused === 0 ? 'struck' : 'refused';
  const groups = [...new Set(report.results.map((r) => r.group))];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(report.app)} · Prova report</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Geist+Mono:wght@400;500;600&family=Geist:wght@400;500;600&family=Newsreader:opsz,wght@6..72,600&display=swap" rel="stylesheet">
<style>${CSS}</style>
</head>
<body>
<main>
<a class="home" href="https://useprova.dev">${MARK}Prova</a>
<div class="head">
<div>
<div class="eyebrow">SEP-31 compatibility report</div>
<h1>${esc(report.app)}</h1>
<p class="meta">Run ${esc(report.startedAt)} in ${(report.durationMs / 1000).toFixed(1)} s, against a fresh mock anchor for each scenario.</p>
</div>
<div class="stamp ${verdict}" aria-label="Verdict: ${verdict}">${verdict === 'struck' ? 'Struck' : 'Refused'}<small>${report.struck}/${report.results.length} scenarios</small></div>
</div>
<div class="counts">
<div class="count struck"><b>${report.struck}</b>struck</div>
<div class="count refused"><b>${report.refused}</b>refused</div>
</div>
${groups
  .map(
    (g) => `<h2>${esc(g)}</h2>
${report.results
  .filter((r) => r.group === g)
  .map(scenarioCard)
  .join('\n')}`,
  )
  .join('\n')}
${sealBlock(o.seal)}
<footer>Struck: the app did what a good app does. Refused: it didn’t, with the evidence above. Made with Prova, the mock Stellar anchor: <a href="https://useprova.dev">useprova.dev</a></footer>
</main>
</body>
</html>
`;
}
