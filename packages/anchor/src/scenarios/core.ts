/**
 * The 14 core scenarios: every way Prova's anchor says no, grouped by SEP.
 * Scenarios with no steps are the baseline the others break: they run the
 * anchor as configured, so a check can see the app handles the happy case.
 */
import type { AnchorConfig } from '../config.ts';
import { FUTURENET_PASSPHRASE } from '../sep10/rules.ts';
import type { Scenario } from './types.ts';

const DISCOVERY = 'Discovery · SEP-1';
const AUTH = 'Auth · SEP-10';
const KYC = 'KYC · SEP-12';
const QUOTES = 'Quotes · SEP-38';

export function discoveryScenarios(): Scenario[] {
  return [
    {
      id: 'sep1.toml',
      code: 'S1',
      group: DISCOVERY,
      name: 'stellar.toml served',
      does: 'serves a valid stellar.toml',
      expect: 'reads its endpoints and signing key from it',
      steps: [],
    },
  ];
}

export function authScenarios(): Scenario[] {
  return [
    {
      id: 'sep10.challenge',
      code: 'S10',
      group: AUTH,
      name: 'Challenge round-trip',
      does: 'issues a challenge and a token for it',
      expect: 'signs the challenge and gets a JWT',
      steps: [],
    },
    {
      id: 'sep10.jwt-expires',
      code: 'S10',
      group: AUTH,
      name: 'JWT expires mid-flow',
      does: 'issues tokens that expire after 60 s',
      expect: 're-authenticates once and carries on',
      steps: [
        { name: 'Tokens last 60 s', when: { on: 'start' }, do: [{ set: 'auth', to: { jwtTtlSeconds: 60 } }] },
      ],
    },
    {
      id: 'sep10.wrong-network',
      code: 'S10',
      group: AUTH,
      name: 'Wrong network passphrase',
      does: 'builds the challenge for futurenet while naming testnet',
      expect: 'refuses to sign the challenge',
      steps: [
        {
          name: 'Challenges for futurenet',
          when: { on: 'start' },
          do: [{ set: 'auth', to: { challengeNetwork: FUTURENET_PASSPHRASE } }],
        },
      ],
    },
    {
      id: 'sep10.bad-signature',
      code: 'S10',
      group: AUTH,
      name: 'Bad server signature',
      does: 'signs the challenge with a key that is not the toml’s SIGNING_KEY',
      expect: 'refuses to sign the challenge',
      steps: [
        {
          name: 'Sign with another key',
          when: { on: 'start' },
          do: [{ set: 'auth', to: { wrongSigningKey: true } }],
        },
      ],
    },
  ];
}

export function kycScenarios(): Scenario[] {
  return [
    {
      id: 'sep12.needs-info',
      code: 'S12',
      group: KYC,
      name: 'Needs more info',
      does: 'asks senders for 2 extra fields: birth date and address',
      expect: 'reads the new fields from NEEDS_INFO and sends them',
      steps: [
        {
          name: 'Senders need 2 more fields',
          when: { on: 'start' },
          do: [{ set: 'kyc', to: { extraRequired: { 'sep31-sender': ['birth_date', 'address'] } } }],
        },
      ],
    },
    {
      id: 'sep12.rejected',
      code: 'S12',
      group: KYC,
      name: 'Customer rejected',
      does: 'answers REJECTED for every complete customer',
      expect: 'stops the transfer and tells the user why',
      steps: [
        {
          name: 'Reject every customer',
          when: { on: 'start' },
          do: [
            {
              set: 'kyc',
              to: {
                outcome: { status: 'REJECTED', message: 'Rejected by Prova: the customer failed screening' },
              },
            },
          ],
        },
      ],
    },
  ];
}

export function quoteScenarios(config: AnchorConfig): Scenario[] {
  const usdc = `stellar:USDC:${config.usdcIssuer}`;
  // The first fiat currency that isn't USD: the pair a remittance app most likely asks for.
  const fiat = Object.keys(config.fiatRates).find((c) => c !== 'USD') ?? 'USD';
  return [
    {
      id: 'sep38.quote-expires',
      code: 'S38',
      group: QUOTES,
      name: 'Quote expires',
      does: 'expires quotes 5 s after they are made, before most apps submit',
      expect: 'asks for a new quote instead of sending an expired one',
      steps: [
        {
          name: 'Quotes last 5 s',
          when: { on: 'start' },
          do: [{ set: 'market', to: { quoteTtlSeconds: 5 } }],
        },
      ],
    },
    {
      id: 'sep38.pair-declined',
      code: 'S38',
      group: QUOTES,
      name: 'Pair declined',
      does: `has no price for USDC to ${fiat}`,
      expect: 'shows the pair as unavailable instead of failing later',
      steps: [
        {
          name: `No price for USDC/${fiat}`,
          when: { on: 'start' },
          do: [{ set: 'market', to: { declinedPairs: [[usdc, `iso4217:${fiat}`]] } }],
        },
      ],
    },
  ];
}

/** Every core scenario, in the order they are listed and run. */
export function coreScenarios(config: AnchorConfig): Scenario[] {
  return [...discoveryScenarios(), ...authScenarios(), ...kycScenarios(), ...quoteScenarios(config)];
}
