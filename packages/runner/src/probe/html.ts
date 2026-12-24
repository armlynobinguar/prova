import { CSS, esc, LOGO, type HtmlSeal } from '../report/html.ts';
import type { ScenarioResult } from '../types.ts';
import type { ProbeReport, Unchecked } from './types.ts';

const EXTRA = `
.chip.unchecked{background:var(--line);color:var(--text)}
.target{font:500 13px 'Geist Mono',ui-monospace,monospace;color:var(--muted);overflow-wrap:anywhere;margin:4px 0 0}
.stopped{border:1px solid var(--coral);color:var(--coral);border-radius:10px;padding:12px 16px;margin-top:20px}
`;

/** The requests a probe made, as a table. */
function requests(r: ScenarioResult | Unchecked): string {
  const list = 'evidence' in r ? r.evidence.calls : r.calls;
  if (!list.length) return '';
  const rows = list.map((c) => {
    const tone = c.status >= 200 && c.status < 400 ? 'ok' : 'bad';
    return `<tr><td>${esc(c.method)}</td><td class="path">${esc(c.path + c.query)}</td><td class="${tone}">${c.status || '–'}</td><td>${c.durationMs} ms</td></tr>`;
  });
  return `<h3>Requests</h3><div class="scroll"><table>
<tr><th>Method</th><th>Path</th><th>Status</th><th>Took</th></tr>
${rows.join('\n')}
</table></div>`;
}

function card(r: ScenarioResult | Unchecked, verdict: string): string {
  const waits = 'evidence' in r ? r.evidence.warps.map((w) => `Prova waited ${w.seconds} s: ${w.why}`) : [];
  const lines = [...r.cited, ...waits];
  return `<details id="${esc(r.id)}"${verdict === 'refused' ? ' open' : ''}>
<summary><span class="chip ${verdict}">${verdict}</span><span class="code">${esc(r.code)}</span><span class="name">${esc(r.name)}</span><span class="why">${esc(r.reason)}</span></summary>
<div class="body">
<p class="reason">${esc(r.reason)}</p>
<dl><dt>Prova</dt><dd>${esc(r.does)}</dd><dt>A compliant anchor</dt><dd>${esc(r.expect)}</dd></dl>
${lines.length ? `<div class="cited"><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></div>` : ''}
${requests(r)}
</div>
</details>`;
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

/** The probe run as one self-contained HTML page: verdicts, what wasn't checked, and the requests behind each. */
export function probeHtml(report: ProbeReport, o: { seal?: HtmlSeal } = {}): string {
  const verdict = report.refused === 0 ? 'struck' : 'refused';
  const all = [
    ...report.results.map((r) => ({ r, v: r.verdict as string, group: r.group })),
    ...report.probe.unchecked.map((u) => ({ r: u, v: 'unchecked', group: u.group as string })),
  ];
  const groups = [...new Set(all.map((x) => x.group))];
  const { probe } = report;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(probe.homeDomain)} · Prova probe</title>
<style>${CSS}${EXTRA}</style>
</head>
<body>
<main>
<a class="home" href="https://useprova.dev">${LOGO}</a>
<div class="head">
<div>
<div class="eyebrow">Reverse mode · anchor probe</div>
<h1>${esc(probe.homeDomain)}</h1>
<p class="meta">Probed ${esc(report.startedAt)} in ${(report.durationMs / 1000).toFixed(1)} s, on Testnet, as ${esc(probe.account)}.</p>
<p class="target">${esc(probe.tomlUrl)}${probe.signingKey ? ` · SIGNING_KEY ${esc(probe.signingKey)}` : ''}</p>
</div>
<div class="stamp ${verdict}" aria-label="Verdict: ${verdict}">${verdict === 'struck' ? 'Struck' : 'Refused'}<small>${report.struck}/${report.results.length} probes</small></div>
</div>
<div class="counts">
<div class="count struck"><b>${report.struck}</b>struck</div>
<div class="count refused"><b>${report.refused}</b>refused</div>
<div class="count"><b>${probe.unchecked.length}</b>unchecked</div>
</div>
${probe.stopped ? `<p class="stopped">Stopped early: ${esc(probe.stopped)}</p>` : ''}
${groups
  .map(
    (g) => `<h2>${esc(g)}</h2>
${all
  .filter((x) => x.group === g)
  .map((x) => card(x.r, x.v))
  .join('\n')}`,
  )
  .join('\n')}
${sealBlock(o.seal)}
<footer>Struck: the anchor did what the SEP asks. Refused: it didn’t, with the requests above. Unchecked: Prova couldn’t tell, and says why. Made with Prova: <a href="https://useprova.dev">useprova.dev</a></footer>
</main>
</body>
</html>
`;
}
