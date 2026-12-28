/**
 * The transfer scenarios: every way Prova's SEP-24 and SEP-6 desk says no.
 * They sit beside the 14 core scenarios, in their own groups, so a run of the
 * core suite is unchanged; `prova run --transfers` adds them.
 */
import type { AnchorConfig } from '../config.ts';
import type { Scenario } from './types.ts';

export const INTERACTIVE = 'Transfers · SEP-24';
export const PROGRAMMATIC = 'Transfers · SEP-6';

export function sep24Scenarios(): Scenario[] {
  return [
    {
      id: 'sep24.deposit',
      code: 'S24',
      group: INTERACTIVE,
      name: 'Interactive deposit',
      does: 'completes a deposit once its page is done',
      expect: 'finishes the page and shows the deposit as completed',
      steps: [],
    },
    {
      id: 'sep24.withdraw',
      code: 'S24',
      group: INTERACTIVE,
      name: 'Interactive withdrawal',
      does: 'completes a withdrawal once it is paid with its memo',
      expect: 'pays withdraw_memo and amount_in, then shows it completed',
      steps: [],
    },
    {
      id: 'sep24.popup-abandoned',
      code: 'S24',
      group: INTERACTIVE,
      name: 'Popup abandoned',
      does: 'expires a transaction left incomplete for 60 s',
      expect: 'sees it expired, stops polling and tells the user',
      steps: [
        {
          name: 'Incomplete for 60 s at most',
          when: { on: 'start' },
          do: [{ set: 'transfers', to: { incompleteTtlSeconds: 60 } }],
        },
      ],
    },
    {
      id: 'sep24.url-expires',
      code: 'S24',
      group: INTERACTIVE,
      name: 'Interactive URL expires',
      does: 'lets an interactive URL open its page for 5 s only',
      expect: 'asks for a new URL instead of leaving the user on a dead page',
      steps: [
        {
          name: 'URLs last 5 s',
          when: { on: 'start' },
          do: [{ set: 'transfers', to: { interactiveTtlSeconds: 5 } }],
        },
      ],
    },
    {
      id: 'sep24.more-info',
      code: 'S24',
      group: INTERACTIVE,
      name: 'Page asks for more',
      does: 'asks for birth date and ID number on a second screen',
      expect: 'fills in the second screen and finishes the deposit',
      steps: [
        {
          name: 'Second screen: 2 more fields',
          when: { on: 'start' },
          do: [{ set: 'transfers', to: { pageFields: ['birth_date', 'id_number'] } }],
        },
      ],
    },
    {
      id: 'sep24.withdraw-stuck',
      code: 'S24',
      group: INTERACTIVE,
      name: 'Withdrawal never settles',
      does: 'takes the payment, then leaves the withdrawal pending_anchor past its 60 s eta',
      expect: 'stops polling after a deadline and tells the user it is delayed',
      steps: [
        {
          name: 'Never settle',
          when: { on: 'start' },
          do: [{ set: 'transfers', to: { processingSeconds: 60, outcome: { status: 'stuck' } } }],
        },
      ],
    },
    {
      id: 'sep24.deposit-refunded',
      code: 'S24',
      group: INTERACTIVE,
      name: 'Deposit refunded',
      does: 'takes the deposit, then refunds it instead of sending USDC',
      expect: 'stops polling at refunded and tells the user',
      steps: [
        {
          name: 'Refund every deposit',
          when: { on: 'start' },
          do: [
            {
              set: 'transfers',
              to: {
                outcome: {
                  status: 'refunded',
                  message: 'The deposit could not be credited and was sent back',
                },
              },
            },
          ],
        },
      ],
    },
    {
      id: 'sep24.wrong-memo',
      code: 'S24',
      group: INTERACTIVE,
      name: 'Withdrawal memo mismatch',
      does: 'matches a withdrawal payment only by its exact memo and amount',
      expect: 'pays with withdraw_memo and amount_in from the transaction',
      steps: [
        {
          name: 'Match strictly',
          when: { on: 'start' },
          do: [{ set: 'transfers', to: { amountMismatch: 'error' } }],
        },
      ],
    },
  ];
}

export function sep6Scenarios(): Scenario[] {
  return [
    {
      id: 'sep6.deposit',
      code: 'S6',
      group: PROGRAMMATIC,
      name: 'Programmatic deposit',
      does: 'gives bank instructions and completes the deposit',
      expect: 'reads the instructions and follows the deposit to completed',
      steps: [],
    },
    {
      id: 'sep6.withdraw',
      code: 'S6',
      group: PROGRAMMATIC,
      name: 'Programmatic withdrawal',
      does: 'gives an account and memo, and completes once paid',
      expect: 'pays that account with that memo and shows it completed',
      steps: [],
    },
    {
      id: 'sep6.needs-kyc',
      code: 'S6',
      group: PROGRAMMATIC,
      name: 'Customer info needed',
      does: 'answers 403 non_interactive_customer_info_needed until name and email are on SEP-12',
      expect: 'sends the fields through SEP-12 and asks again',
      steps: [
        {
          name: 'Need name and email first',
          when: { on: 'start' },
          do: [{ set: 'transfers', to: { kycFields: ['first_name', 'last_name', 'email_address'] } }],
        },
      ],
    },
    {
      id: 'sep6.kyc-mid-flow',
      code: 'S6',
      group: PROGRAMMATIC,
      name: 'KYC asked mid-flow',
      does: 'accepts the deposit, then asks for birth date and address in pending_customer_info_update',
      expect: 'sends the fields through SEP-12 so the deposit completes',
      steps: [
        {
          name: 'Ask for 2 more fields once funded',
          when: { on: 'start' },
          do: [{ set: 'transfers', to: { infoUpdateFields: ['birth_date', 'address'] } }],
        },
      ],
    },
    {
      id: 'sep6.amount-limits',
      code: 'S6',
      group: PROGRAMMATIC,
      name: 'Amount outside limits',
      does: 'takes 1 to 50 USDC only',
      expect: 'reads the limits from /info and tells the user instead of sending 100',
      steps: [
        {
          name: 'At most 50 USDC',
          when: { on: 'start' },
          do: [{ set: 'transfers', to: { maxAmount: '50' } }],
        },
      ],
    },
    {
      id: 'sep6.deposit-disabled',
      code: 'S6',
      group: PROGRAMMATIC,
      name: 'Deposits disabled',
      does: 'lists USDC with deposits disabled',
      expect: 'reads /info and doesn’t offer the deposit',
      steps: [
        {
          name: 'No USDC deposits',
          when: { on: 'start' },
          do: [{ set: 'transfers', to: { depositDisabled: ['USDC'] } }],
        },
      ],
    },
  ];
}

/** Every transfer scenario, in the order they are listed and run. `config` is for symmetry with the core list. */
export function transferScenarios(_config?: AnchorConfig): Scenario[] {
  return [...sep24Scenarios(), ...sep6Scenarios()];
}

/** Whether a scenario is one of the transfer scenarios rather than a core one. */
export const isTransferScenario = (s: Pick<Scenario, 'code'>) => s.code === 'S24' || s.code === 'S6';
