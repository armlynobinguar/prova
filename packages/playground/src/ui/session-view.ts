import { shortToken } from '../flow/exchange.ts';
import type { Session } from '../flow/session.ts';
import { fill, h } from './dom.ts';

/** What the walkthrough holds: the test account, the token and the ids it got back. */
export function renderSession(root: HTMLElement, s: Session): void {
  const row = (label: string, value: string | null | undefined) =>
    value ? [h('dt', {}, label), h('dd', {}, h('code', {}, value))] : [];
  fill(
    root,
    h('h2', {}, 'This session'),
    h(
      'dl',
      { class: 'facts' },
      ...row('Test account', s.keypair.publicKey()),
      ...row('Token', s.token ? shortToken(s.token) : null),
      ...row('Sender id', s.senderId),
      ...row('Receiver id', s.receiverId),
      ...row(
        'Quote',
        s.quote
          ? `${s.quote.sellAmount} USDC → ${s.quote.buyAmount} ${s.quote.buyAsset.split(':').at(-1)}`
          : null,
      ),
    ),
    h(
      'p',
      { class: 'note' },
      'A random key made in your browser. It holds no funds and is gone when you start over.',
    ),
  );
}
