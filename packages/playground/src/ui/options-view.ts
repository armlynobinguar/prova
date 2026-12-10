import type { Options } from '../flow/session.ts';
import { isAmount } from '../flow/units.ts';
import { fill, h } from './dom.ts';

const PAYOUTS: [Options['payout'], string][] = [
  ['iso4217:PHP', 'Philippine pesos (quoted)'],
  ['iso4217:MXN', 'Mexican pesos (quoted)'],
  ['iso4217:USD', 'US dollars (quoted)'],
  ['usdc', 'USDC as is (no quote)'],
];

const PAYMENTS: [Options['payment'], string][] = [
  ['exact', 'Exact amount, with the memo'],
  ['short', 'One stroop short'],
  ['no-memo', 'Without the memo'],
];

function select<T extends string>(name: string, value: T, choices: [T, string][]) {
  return h(
    'select',
    { name, id: `opt-${name}` },
    ...choices.map(([v, label]) => h('option', { value: v, selected: v === value }, label)),
  );
}

/**
 * The options form. Changing anything starts a fresh walkthrough, since a
 * transfer's amount and currency are fixed once the quote is taken.
 */
export function renderOptions(
  root: HTMLElement,
  options: Options,
  disabled: boolean,
  onApply: (o: Options) => void,
): void {
  const amount = h('input', {
    name: 'amount',
    id: 'opt-amount',
    inputmode: 'decimal',
    value: options.amount,
    autocomplete: 'off',
  });
  const error = h('p', { class: 'field-error', role: 'alert' });
  const form = h(
    'form',
    {
      class: 'options',
      onsubmit: (e: Event) => {
        e.preventDefault();
        const data = new FormData(form);
        const next: Options = {
          amount: String(data.get('amount') ?? '').trim(),
          payout: data.get('payout') as Options['payout'],
          deliveryMethod: data.get('deliveryMethod') as Options['deliveryMethod'],
          payment: data.get('payment') as Options['payment'],
        };
        if (!isAmount(next.amount)) {
          error.textContent = 'Enter a positive amount with at most 7 decimals.';
          amount.focus();
          return;
        }
        error.textContent = '';
        onApply(next);
      },
    },
    h('label', { for: 'opt-amount' }, 'Send (USDC)'),
    amount,
    h('label', { for: 'opt-payout' }, 'Receiver gets'),
    select('payout', options.payout, PAYOUTS),
    h('label', { for: 'opt-deliveryMethod' }, 'Paid out by'),
    select('deliveryMethod', options.deliveryMethod, [
      ['bank_account', 'Bank account'],
      ['cash_pickup', 'Cash pickup'],
    ]),
    h('label', { for: 'opt-payment' }, 'The sender pays'),
    select('payment', options.payment, PAYMENTS),
    error,
    h('button', { type: 'submit', class: 'btn btn-quiet', disabled }, 'Start over with these'),
  );
  fill(root, form);
}
