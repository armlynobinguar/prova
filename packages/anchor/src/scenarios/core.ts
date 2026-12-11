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

/** Every core scenario, in the order they are listed and run. */
export function coreScenarios(_config: AnchorConfig): Scenario[] {
  return [...discoveryScenarios(), ...authScenarios()];
}
