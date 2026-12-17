import { Keypair } from '@stellar/stellar-base';
import { createAnchor, loadConfig } from '@prova/anchor';
import type { FetchLike } from '../flow/exchange.ts';

/** How long a paid transfer stays pending_receiver in the sandbox, so the timeline shows it. */
const SANDBOX_DELIVERY_SECONDS = '3';

function randomHex(bytes: number): string {
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

/**
 * A real Prova anchor running inside this browser tab: the same code as
 * `pnpm dev`, with fresh throwaway keys. Each visitor gets their own, it
 * keeps nothing once the tab closes, and no request leaves the browser.
 */
export function sandboxAnchor(origin: string): { send: FetchLike; signingKey: string } {
  const signer = Keypair.random();
  const config = loadConfig({
    PROVA_PUBLIC_URL: origin,
    PROVA_SIGNING_SECRET: signer.secret(),
    PROVA_JWT_SECRET: randomHex(32),
    PROVA_DELIVERY_SECONDS: SANDBOX_DELIVERY_SECONDS,
  });
  // Callbacks would be the one thing to leave the tab, so here they are logged but not sent.
  const fetch = () => Promise.reject(new Error('The anchor in this tab sends no callbacks out of it'));
  const { app } = createAnchor({ config, fetch });
  const send: FetchLike = async (input, init) => app.request(input, init);
  return { send, signingKey: signer.publicKey() };
}
