/** What `prova init` writes: an app file that already finds the anchor, to fill in with calls to your own code. */
export const APP_TEMPLATE = `import type { AppUnderTest, RunContext } from 'useprova';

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
    // 1. Discover the anchor. This part is done, so the first scenario is struck already.
    const anchor = await discover(ctx);
    const answer = await ctx.fetch(\`\${anchor.webAuth}?account=\${ctx.keypair.publicKey()}\`);
    const challenge = (await answer.json()) as { transaction: string; network_passphrase: string };

    // 2. Log in over SEP-10: check the challenge, sign it with ctx.keypair and POST it to anchor.webAuth.
    void challenge;
    // 3. Register the sender and receiver at anchor.kyc (SEP-12) until both are ACCEPTED.
    // 4. Get a firm quote at anchor.quotes (SEP-38), and a new one if it expires before you send.
    // 5. POST to anchor.payments + '/transactions' (SEP-31), register ctx.callbackUrl, then
    //    ctx.pay with the account, memo and amount it gives you.
    // 6. Watch the transaction to a final status and ctx.note each one you act on.
  },

  onCallback(body) {
    // A signed status callback from the anchor. Verify the Signature header in your real app.
    void body;
    return 200;
  },
};

/** Where the anchor's servers are. An app that hard-codes these breaks when the anchor moves one. */
async function discover(ctx: RunContext) {
  const toml = await (await ctx.fetch(\`\${ctx.baseUrl}/.well-known/stellar.toml\`)).text();
  const read = (key: string) => {
    const value = new RegExp(\`^\${key}\\\\s*=\\\\s*"([^"]+)"\`, 'm').exec(toml)?.[1];
    if (!value) throw new Error(\`stellar.toml has no \${key}\`);
    return value;
  };
  return {
    network: read('NETWORK_PASSPHRASE'),
    signingKey: read('SIGNING_KEY'),
    webAuth: read('WEB_AUTH_ENDPOINT'),
    kyc: read('KYC_SERVER'),
    quotes: read('ANCHOR_QUOTE_SERVER'),
    payments: read('DIRECT_PAYMENT_SERVER'),
  };
}

export default app;
`;
