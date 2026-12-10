export type StepId = 'toml' | 'auth' | 'sender' | 'receiver' | 'quote' | 'transfer' | 'pay' | 'watch';

export interface StepInfo {
  id: StepId;
  title: string;
  /** The SEP the step speaks, as a label. */
  sep: string;
  /** One line on what the step does. */
  does: string;
  /** What a real integration should check at this point. */
  check: string;
}

/** The walkthrough, in order. Each step needs the ones before it. */
export const STEPS: readonly StepInfo[] = [
  {
    id: 'toml',
    title: 'Discover the anchor',
    sep: 'SEP-1',
    does: 'Reads stellar.toml for the network, the signing key and every server.',
    check: 'Use the endpoints the toml lists, not hard-coded URLs, and remember SIGNING_KEY.',
  },
  {
    id: 'auth',
    title: 'Log in',
    sep: 'SEP-10',
    does: 'Gets a challenge, checks the anchor signed it, signs it with a test key and swaps it for a token.',
    check: 'Refuse a challenge the anchor did not sign, and sign it before it expires.',
  },
  {
    id: 'sender',
    title: 'Register the sender',
    sep: 'SEP-12',
    does: 'Sends the sender’s name and email as a sep31-sender customer.',
    check: 'Read the status: only ACCEPTED customers can send. NEEDS_INFO lists what is missing.',
  },
  {
    id: 'receiver',
    title: 'Register the receiver',
    sep: 'SEP-12',
    does: 'Sends the receiver’s name and bank details as a sep31-receiver customer.',
    check: 'Receivers need different fields from senders: ask GET /customer?type=sep31-receiver.',
  },
  {
    id: 'quote',
    title: 'Get a firm quote',
    sep: 'SEP-38',
    does: 'Asks for a quote from USDC to the payout currency.',
    check: 'A firm quote expires at expires_at: open the transaction and pay before then.',
  },
  {
    id: 'transfer',
    title: 'Open the transaction',
    sep: 'SEP-31',
    does: 'Opens the transfer with both customers and the quote, and learns where to pay.',
    check: 'customer_info_needed means a customer is not ready. Keep the account and memo exactly.',
  },
  {
    id: 'pay',
    title: 'Pay on Stellar',
    sep: 'Stellar',
    does: 'Tells Prova a USDC payment arrived, as Horizon would. No real funds move.',
    check: 'Pay the exact amount with the ID memo, or the anchor cannot match the payment.',
  },
  {
    id: 'watch',
    title: 'Watch it complete',
    sep: 'SEP-31',
    does: 'Polls the transaction until it reaches a final status.',
    check: 'Treat completed, error, refunded and expired as final, and show status_message.',
  },
];

export const FINAL_STATUSES = ['completed', 'error', 'refunded', 'expired'];

export function stepInfo(id: StepId): StepInfo {
  return STEPS.find((s) => s.id === id)!;
}
