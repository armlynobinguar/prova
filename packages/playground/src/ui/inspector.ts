import type { Exchange } from '../flow/exchange.ts';
import { stepInfo, type StepId } from '../flow/steps.ts';
import { fill, h } from './dom.ts';
import { prettyJson, shortPath, statusClass, toCurl } from './format.ts';

/** Copies text and briefly says so on the button. */
async function copy(button: HTMLButtonElement, text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Copied';
  } catch {
    button.textContent = 'Copy failed';
  }
  setTimeout(() => (button.textContent = 'Copy curl'), 1500);
}

function detail(e: Exchange, origin: string): HTMLElement {
  const curl = h('button', { type: 'button', class: 'btn' }, 'Copy curl') as HTMLButtonElement;
  curl.addEventListener('click', () => void copy(curl, toCurl(e, origin)));
  const headers = Object.entries(e.headers)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  return h(
    'div',
    { class: 'detail' },
    h('div', { class: 'detail-head' }, h('code', {}, `${e.method} ${e.path}`), curl),
    headers && h('pre', { class: 'headers' }, headers),
    e.requestBody !== null && h('h4', {}, 'Request'),
    e.requestBody !== null && h('pre', {}, prettyJson(e.requestBody)),
    h('h4', {}, `Response · ${e.status} · ${e.ms} ms`),
    h('pre', {}, prettyJson(e.responseBody) || '(empty)'),
  );
}

/**
 * Every request the playground made, newest first. Opening one shows the
 * request and the anchor's answer in full.
 */
export function renderInspector(
  root: HTMLElement,
  exchanges: readonly Exchange[],
  open: Set<number>,
  origin: string,
): void {
  if (exchanges.length === 0) {
    fill(
      root,
      h(
        'p',
        { class: 'empty' },
        'Run a step and its requests appear here, newest first. Open one to see it whole, with a curl to repeat it.',
      ),
    );
    return;
  }
  const rows = [...exchanges].reverse().map((e) => {
    const d = h(
      'details',
      { class: 'exchange', open: open.has(e.id) },
      h(
        'summary',
        {},
        h('span', { class: 'sep' }, stepInfo(e.step as StepId)?.sep ?? e.step),
        h('span', { class: 'method' }, e.method),
        h('code', { class: 'path' }, shortPath(e.path)),
        h('span', { class: `code code-${statusClass(e.status)}` }, String(e.status)),
      ),
      detail(e, origin),
    );
    d.addEventListener('toggle', () => (d.open ? open.add(e.id) : open.delete(e.id)));
    return d;
  });
  fill(root, ...rows);
}
