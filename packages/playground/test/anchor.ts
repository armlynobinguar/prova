import { Keypair } from '@stellar/stellar-sdk';
import { createAnchor, defaultKycRules, defaultSep31Rules, loadConfig } from '@prova/anchor';
import { RecordingClient } from '../src/flow/exchange.ts';
import { newSession, type Options } from '../src/flow/session.ts';

/** A Prova anchor in-process, and a playground client wired straight to it. */
export function anchorUnderTest(o: { options?: Partial<Options>; deliverySeconds?: number } = {}) {
  const config = loadConfig({
    PROVA_PUBLIC_URL: 'https://acme.prova.test',
    PROVA_SIGNING_SECRET: Keypair.random().secret(),
    PROVA_JWT_SECRET: 'x'.repeat(48),
  });
  let clock = Date.now();
  const kyc = defaultKycRules();
  const sep31 = defaultSep31Rules({ deliverySeconds: o.deliverySeconds ?? 0 });
  const { app, desk } = createAnchor({ config, kyc, sep31, now: () => clock });
  const client = new RecordingClient((input, init) => Promise.resolve(app.request(input, init)));
  const session = newSession(o.options);
  return { app, desk, config, kyc, sep31, client, session, advance: (s: number) => (clock += s * 1000) };
}
