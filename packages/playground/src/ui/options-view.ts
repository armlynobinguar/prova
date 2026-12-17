import type { Options } from '../flow/session.ts';
import { isAmount } from '@prova/checks/units';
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

const field = (id: string, label: string, control: HTMLElement) =>
  h('div', { class: 'option' }, h('label', { for: id }, label), control);

const same = (a: Options, b: Options) => (Object.keys(a) as (keyof Options)[]).every((k) => a[k] === b[k]);

export interface OptionsForm {
  /**
   * What the form asks for now, or null when the amount isn't one: then the
   * form says so and takes the keyboard.
   */
  read: () => Options | null;
  /** Whether it asks for something other than `options`. */
  differs: (options: Options) => boolean;
}

/**
 * The options form. A transfer's amount and currency are fixed once the quote
 * is taken, so new options always mean a fresh walkthrough.
 */
export function renderOptions(
  root: HTMLElement,
  options: Options,
  disabled: boolean,
  onApply: (o: Options) => void,
): OptionsForm {
  const amount = h('input', {
    name: 'amount',
    id: 'opt-amount',
    inputmode: 'decimal',
    value: options.amount,
    autocomplete: 'off',
    'aria-describedby': 'opt-error',
  });
  const error = h('p', { class: 'field-error', id: 'opt-error', role: 'alert' });
  // Only offered once the form asks for something new.
  const apply = h(
    'button',
    { type: 'submit', class: 'btn', disabled, hidden: true },
    'Start over with these',
  );
  const values = (): Options => {
    const data = new FormData(form);
    return {
      amount: String(data.get('amount') ?? '').trim(),
      payout: data.get('payout') as Options['payout'],
      deliveryMethod: data.get('deliveryMethod') as Options['deliveryMethod'],
      payment: data.get('payment') as Options['payment'],
    };
  };
  const read = (): Options | null => {
    const next = values();
    const ok = isAmount(next.amount);
    error.textContent = ok ? '' : 'Enter a positive amount with at most 7 decimals.';
    amount.toggleAttribute('aria-invalid', !ok);
    if (ok) return next;
    amount.focus();
    return null;
  };
  const form = h(
    'form',
    {
      class: 'options',
      oninput: () => (apply.hidden = same(values(), options)),
      onsubmit: (e: Event) => {
        e.preventDefault();
        const next = read();
        if (next) onApply(next);
      },
    },
    field('opt-amount', 'Send (USDC)', amount),
    field('opt-payout', 'Receiver gets', select('payout', options.payout, PAYOUTS)),
    field(
      'opt-deliveryMethod',
      'Paid out by',
      select('deliveryMethod', options.deliveryMethod, [
        ['bank_account', 'Bank account'],
        ['cash_pickup', 'Cash pickup'],
      ]),
    ),
    field('opt-payment', 'The sender pays', select('payment', options.payment, PAYMENTS)),
    apply,
    error,
  );
  fill(root, form);
  return { read, differs: (o) => !same(values(), o) };
}
