import { h } from '@prova/playground/dom';
import { prettyJson, toCurl } from '@prova/playground/format';
import type { Check } from '@prova/checks/types';
import type { Row } from '../log/rows.ts';
import type { SepCall } from '@prova/checks/call';

const MARK = new Map<boolean | null, [string, string, string]>([
  [true, ['✓', 'is-ok', 'Right']],
  [false, ['✕', 'is-bad', 'Problem']],
  [null, ['•', 'is-note', 'Note']],
]);

function checkLine(c: Check): HTMLElement {
  const [sign, tone, word] = MARK.get(c.ok)!;
  return h(
    'li',
    { class: 'check' },
    h('span', { class: `sign ${tone}`, 'aria-hidden': 'true' }, sign),
    h('span', { class: 'sr' }, `${word}: `),
    h('span', { class: 'check-text' }, c.text),
    h('span', { class: 'ref' }, c.ref),
  );
}

/** The call as a curl command. The token isn't kept, so the command reads it from $TOKEN. */
export function curlOf(call: SepCall): string {
  const { origin, pathname, search } = new URL(call.url);
  return toCurl(
    {
      id: 0,
      step: call.route,
      method: call.method,
      path: pathname + search,
      headers: call.bearer ? { authorization: 'Bearer' } : {},
      requestBody: call.requestBody,
      status: call.status,
      responseBody: call.responseBody,
      ms: call.ms,
      at: call.at,
    },
    origin,
  );
}

function copyButton(call: SepCall): HTMLElement {
  const button = h('button', { type: 'button', class: 'btn' }, 'Copy curl');
  const say = (text: string) => {
    button.textContent = text;
    setTimeout(() => (button.textContent = 'Copy curl'), 1500);
  };
  button.addEventListener('click', () => {
    navigator.clipboard.writeText(curlOf(call)).then(
      () => say('Copied'),
      () => say(copyOldWay(curlOf(call)) ? 'Copied' : 'Copy failed'),
    );
  });
  return button;
}

/** DevTools panels often can't use the clipboard API; a selected text box still works there. */
function copyOldWay(text: string): boolean {
  const box = h('textarea', { class: 'sr' });
  box.value = text;
  document.body.append(box);
  box.select();
  const copied = document.execCommand('copy');
  box.remove();
  return copied;
}

/** One call in full: its checks, then what was sent and what came back. */
export function detail(row: Row): HTMLElement {
  const { call } = row;
  const when = new Date(call.at).toLocaleTimeString();
  return h(
    'div',
    { class: 'detail' },
    h('div', { class: 'detail-head' }, h('h2', {}, row.title), copyButton(call)),
    h(
      'p',
      { class: 'quiet mono' },
      `${call.method} ${call.url}`,
      h('br'),
      `${when} · ${call.ms} ms${row.count > 1 ? ` · ${row.count} calls, the last shown` : ''}`,
    ),
    h('h3', { class: 'eyebrow' }, 'Spec checks'),
    row.checks.length > 0
      ? h('ul', { class: 'checks' }, ...row.checks.map(checkLine))
      : h('p', { class: 'quiet' }, 'Nothing to check on this call.'),
    call.requestBody !== null && h('h3', { class: 'eyebrow' }, 'Request'),
    call.requestBody !== null && h('pre', {}, prettyJson(call.requestBody)),
    h('h3', { class: 'eyebrow' }, 'Answer'),
    h('pre', {}, prettyJson(call.responseBody) || call.error || '(empty)'),
  );
}
