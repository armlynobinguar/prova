import { h } from '@prova/playground/dom';
import type { CallbackProbe, ReceiverCheck } from '@prova/runner/dashboard';
import { pretty } from './format.ts';
import { command, eyebrow } from './parts.ts';

export interface CallbacksView {
  /** The key callbacks are signed with, or null where nothing can be checked (the sample). */
  signingKey: string | null;
  url: string;
  check: ReceiverCheck | null;
  checking: boolean;
  error: string | null;
}

export interface CallbacksActions {
  url: (url: string) => void;
  check: () => void;
}

/** Sends your callback receiver what an anchor sends, good and bad, and says how it answered. */
export function callbacksPage(v: CallbacksView, act: CallbacksActions): HTMLElement {
  return h(
    'div',
    { class: 'runs' },
    h(
      'section',
      { class: 'headline' },
      h(
        'div',
        {},
        h('h1', { tabindex: -1 }, 'Check your callback receiver'),
        h(
          'p',
          {},
          'Prova sends it five SEP-31 status callbacks. A careful receiver takes the signed one and the same one again, and refuses one signed by another key, one too old and one changed after signing.',
        ),
      ),
    ),
    v.signingKey === null
      ? h(
          'section',
          { class: 'state' },
          eyebrow('On your machine'),
          h('h2', {}, 'The checker runs from your dashboard'),
          h(
            'p',
            {},
            'It sends real requests to your receiver, so it needs the dashboard running where the receiver can be reached.',
          ),
          command('npx useprova dashboard my-app.ts'),
        )
      : h(
          'div',
          { class: 'split' },
          h('section', { 'aria-label': 'Receiver' }, form(v, act), v.check && results(v.check)),
          h(
            'aside',
            {},
            h(
              'section',
              { class: 'card' },
              eyebrow('Trust this signing key'),
              h('p', { class: 'mono key', id: 'signing-key' }, v.signingKey),
              h(
                'p',
                { class: 'dim' },
                'It stands for the SIGNING_KEY in the anchor’s stellar.toml. Set PROVA_SIGNING_SECRET before starting the dashboard to sign with your local anchor’s key instead.',
              ),
            ),
            h(
              'section',
              { class: 'card' },
              eyebrow('What a receiver checks'),
              h(
                'p',
                { class: 'dim' },
                'The Signature header is t=<timestamp>, s=<base64 signature> over <timestamp>.<your host>.<body>. Check it against the key, and refuse it when the timestamp is more than a couple of minutes old.',
              ),
            ),
          ),
        ),
  );
}

function form(v: CallbacksView, act: CallbacksActions): HTMLElement {
  return h(
    'form',
    {
      class: 'receiver',
      novalidate: true,
      onsubmit: (e) => {
        e.preventDefault();
        act.check();
      },
    },
    h('label', { for: 'receiver-url' }, 'Your receiver’s URL'),
    h(
      'div',
      { class: 'with-unit' },
      h('input', {
        id: 'receiver-url',
        type: 'url',
        value: v.url,
        spellcheck: 'false',
        autocomplete: 'url',
        placeholder: 'http://localhost:3000/callbacks',
        oninput: (e) => act.url((e.target as HTMLInputElement).value),
      }),
      h(
        'button',
        { type: 'submit', id: 'check-receiver', class: 'btn btn-go', disabled: v.checking },
        v.checking ? 'Checking…' : 'Check it',
      ),
    ),
    v.error && h('p', { class: 'alert', role: 'alert' }, v.error),
  );
}

function results(check: ReceiverCheck): HTMLElement {
  const all = check.probes.length;
  return h(
    'section',
    { class: 'probes', 'aria-labelledby': 'probes-h', 'aria-live': 'polite' },
    h(
      'h2',
      { id: 'probes-h', tabindex: -1 },
      check.refused === 0 ? `All ${all} struck.` : `${check.struck} of ${all} struck.`,
    ),
    h('p', { class: 'dim mono' }, check.url),
    h('ol', {}, ...check.probes.map(probe)),
  );
}

function probe(p: CallbackProbe): HTMLElement {
  return h(
    'li',
    { class: `part part-${p.verdict}` },
    h(
      'div',
      { class: 'probe-head' },
      h('b', {}, p.name),
      h('span', { class: `chip chip-${p.verdict}` }, p.verdict === 'struck' ? 'Struck' : 'Refused'),
    ),
    h('p', {}, p.reason, h('span', { class: 'dim' }, ` · expected ${p.expect} · ${p.durationMs} ms`)),
    h('p', { class: 'dim' }, p.why),
    h(
      'details',
      {},
      h('summary', {}, 'What was sent and what came back'),
      h('h3', {}, 'Signature'),
      h('pre', {}, p.request.headers.signature ?? ''),
      h('h3', {}, 'Body'),
      h('pre', {}, pretty(p.request.body)),
      h('h3', {}, p.status === null ? 'No answer' : `Answer · ${p.status}`),
      h('pre', {}, p.error ?? (p.responseBody ? pretty(p.responseBody) : '(empty)')),
    ),
  );
}
