/** What `prova init` writes: an app file to fill in with calls to your own code. */
export const APP_TEMPLATE = `import type { AppUnderTest } from '@prova/runner';

/**
 * Your SEP-31 app, as Prova runs it. For each scenario Prova starts a fresh mock
 * anchor that misbehaves in one way, calls run() once, and checks what your app did.
 *
 * Use ctx.fetch for every request to the anchor (ctx.baseUrl is its home),
 * ctx.sleep instead of setTimeout (waits are instant), and ctx.pay to pay a
 * transaction without a wallet. Say what your app did with ctx.note:
 *   ctx.note('status', 'completed')     it acted on a transaction status
 *   ctx.note('told-user', 'message')    it showed the user something
 *   ctx.note('gave-up', 'why')          it stopped trying
 */
const app: AppUnderTest = {
  name: 'My remittance app',

  async run(ctx) {
    const toml = await (await ctx.fetch(\`\${ctx.baseUrl}/.well-known/stellar.toml\`)).text();
    // 1. Read WEB_AUTH_ENDPOINT, KYC_SERVER, ANCHOR_QUOTE_SERVER, DIRECT_PAYMENT_SERVER and SIGNING_KEY.
    // 2. Log in over SEP-10 with ctx.keypair. Check the challenge before signing it.
    // 3. Register the sender and receiver over SEP-12 until both are ACCEPTED.
    // 4. Get a firm SEP-38 quote, and a new one if it expires before you send.
    // 5. POST /transactions, register ctx.callbackUrl, then ctx.pay with the memo and amount it gives you.
    // 6. Watch the transaction to a final status and ctx.note each one you act on.
    void toml;
  },

  onCallback(body) {
    // A signed status callback from the anchor. Verify the Signature header in your real app.
    void body;
    return 200;
  },
};

export default app;
`;
