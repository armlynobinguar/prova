import type { Evidence, RunReport, ScenarioResult } from '../types.ts';

const HTML: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Everything in a report comes from a run, some of it from the app under test: escape all of it. */
export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => HTML[c]!);

/** The logo, inline: a report is one file with nothing beside it. packages/brand/test checks it against the original. */
export const LOGO = `<svg width="116.48" height="28" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 416 100" role="img" aria-label="Prova"><path d="M29 0H67L23 94L0 71V29Z" fill="#d7ff3a"/><path d="M79 8L100 29V71L71 100H37Z" fill="#ff6a4d"/><path d="M131.31 78.72V19.56H176.89Q182.74 19.56 187.08 22.14Q191.42 24.72 193.88 29.23Q196.33 33.75 196.33 39.68Q196.33 45.61 193.83 50.22Q191.34 54.82 186.95 57.35Q182.57 59.89 176.72 59.89H148.77V78.72ZM148.77 46.9H171.9Q175.77 46.9 177.79 45.06Q179.81 43.21 179.81 39.77Q179.81 37.44 178.87 35.85Q177.92 34.26 176.2 33.4Q174.48 32.54 171.9 32.54H148.77ZM199.77 78.72V33.32H212.67L213.7 41.06H214.47Q215.76 38.3 217.87 36.33Q219.98 34.35 222.64 33.32Q225.31 32.28 228.32 32.28Q230.04 32.28 231.63 32.5Q233.22 32.71 234.6 33.32V45.79H227.03Q224.02 45.79 221.87 46.78Q219.72 47.76 218.34 49.44Q216.97 51.12 216.32 53.23Q215.68 55.33 215.68 57.74V78.72ZM263.84 79.76Q254.81 79.76 248.1 77.13Q241.39 74.51 237.65 69.22Q233.91 63.93 233.91 56.02Q233.91 48.02 237.65 42.78Q241.39 37.53 248.1 34.91Q254.81 32.28 263.84 32.28Q272.95 32.28 279.66 34.91Q286.37 37.53 290.07 42.78Q293.76 48.02 293.76 56.02Q293.76 63.93 290.07 69.22Q286.37 74.51 279.66 77.13Q272.95 79.76 263.84 79.76ZM263.84 69.01Q268.39 69.01 271.4 67.46Q274.41 65.91 275.92 63.2Q277.42 60.49 277.42 56.88V55.16Q277.42 51.55 275.92 48.84Q274.41 46.13 271.4 44.63Q268.39 43.12 263.84 43.12Q259.36 43.12 256.35 44.63Q253.34 46.13 251.84 48.84Q250.33 51.55 250.33 55.16V56.88Q250.33 60.49 251.84 63.2Q253.34 65.91 256.35 67.46Q259.36 69.01 263.84 69.01ZM314.49 78.72 292.82 33.32H310.1L318.79 53.87Q319.39 55.16 320.12 57.1Q320.85 59.03 321.63 61.05Q322.4 63.07 323 64.62H323.78Q324.38 63.07 325.11 61.01Q325.84 58.94 326.62 56.97Q327.39 54.99 327.91 53.7L336.51 33.32H353.1L331.43 78.72ZM372.28 79.76Q368.07 79.76 364.41 79.15Q360.76 78.55 358.05 77.05Q355.34 75.54 353.83 72.92Q352.33 70.3 352.33 66.25Q352.33 60.84 355.25 57.7Q358.18 54.56 363.6 53.14Q369.01 51.72 376.37 51.33Q383.72 50.95 392.58 50.95V49.57Q392.58 46.9 391.24 45.36Q389.91 43.81 387.37 43.12Q384.84 42.43 381.05 42.43Q378.3 42.43 375.72 42.86Q373.14 43.29 371.51 44.2Q369.87 45.1 369.87 46.65V47.33H353.79Q353.71 46.99 353.71 46.73Q353.71 46.47 353.71 46.04Q353.71 42 356.89 38.91Q360.07 35.81 366.35 34.05Q372.63 32.28 381.83 32.28Q390.43 32.28 396.36 33.79Q402.3 35.29 405.35 38.61Q408.4 41.92 408.4 47.51V65.65Q408.4 67.11 409.09 68.06Q409.78 69.01 411.24 69.01H415.8V78.12Q414.59 78.64 411.93 79.2Q409.26 79.76 406.25 79.76Q402.04 79.76 399.46 78.9Q396.88 78.04 395.63 76.53Q394.38 75.03 393.87 73.22H393.18Q390.77 75.2 387.55 76.7Q384.32 78.21 380.54 78.98Q376.75 79.76 372.28 79.76ZM376.75 69.69Q378.73 69.69 381.35 69.22Q383.98 68.75 386.56 67.8Q389.14 66.86 390.86 65.35Q392.58 63.85 392.58 61.7V59.12Q384.06 59.12 378.65 59.8Q373.23 60.49 370.65 61.91Q368.07 63.33 368.07 65.57Q368.07 67.29 369.31 68.19Q370.56 69.09 372.58 69.39Q374.6 69.69 376.75 69.69Z" fill="currentColor"/></svg>`;

export const CSS = `
:root{--ink:#0b1716;--panel:#10201e;--line:#1e3330;--text:#e6efec;--muted:#8fa39e;--lime:#d7ff3a;--coral:#ff6a4d}
*{box-sizing:border-box}
body{margin:0;background:var(--ink);color:var(--text);font:15px/1.55 Geist,system-ui,-apple-system,'Segoe UI',sans-serif}
main{max-width:1080px;margin:0 auto;padding:32px 24px 96px}
.home{display:inline-flex;margin-bottom:36px}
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
@media print{:root{--ink:#fff;--panel:#fff;--line:#c9d2cf;--text:#111;--muted:#4d5c58;--lime:#4b6300;--coral:#b03015}.chip{color:#fff!important}details{break-inside:avoid}details>.body{display:block}.home path:first-child{fill:#0b1716}}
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
}

function sealBlock(seal: HtmlSeal | undefined): string {
  if (!seal) return '';
  return `<section class="seal" aria-label="Signature">
<div class="eyebrow">Signed</div>
<p>By <code>${esc(seal.signer)}</code></p>
<p>sha256 <code>${esc(seal.digest)}</code></p>
<p>Check that nothing was changed: <code>npx useprova verify ${esc(seal.file)} --signer ${esc(seal.signer)}</code></p>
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
<a class="home" href="https://useprova.dev">${LOGO}</a>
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
