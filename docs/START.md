# Getting started: from nothing to a first verdict

See Prova work on its demo app, then put your own app through it and get its login right. All it needs is Node 22 or
later. Back to the [README](../README.md).

## 1. See it work

```bash
npx useprova run --demo
```

The demo app sends 100 USDC to be paid out in pesos, once for each of the 14 scenarios. Each time a fresh mock anchor
misbehaves in one way, and Prova judges what the app did: **struck** when it did what a good app does, **refused** when
it didn't.

```
✓ struck   S10  Challenge round-trip
✗ refused  S10  JWT expires mid-flow
…
✗ S10 · JWT expires mid-flow sep10.jwt-expires
  Anchor: issues tokens that expire after 60 s
  A good app: re-authenticates once and carries on
  Refused: Got 401 once its token expired and never logged in again
    PUT /sep12/customer → 401 (+61.0 s)
```

Two are refused on purpose, so you can see what a refusal looks like. The lines under it are the evidence: the calls,
the steps of the scenario and what the app said it did.

## 2. Start your app file

```bash
npx useprova init my-app.ts
npx useprova run my-app.ts
```

An app file tells Prova how to make your app do one transfer. This one finds the anchor's servers and asks for a login
challenge, and stops there. That is enough for three scenarios: it reads `stellar.toml` the right way, and it doesn't
sign the two challenges nobody should sign. It doesn't sign good ones yet either, so the other eleven are refused.

## 3. Log in

Add the Stellar SDK to your project with `npm install @stellar/stellar-sdk`, import what you need at the top of the
file, and add a `login` next to `discover`:

```ts
import { Keypair, TransactionBuilder, type Transaction } from '@stellar/stellar-sdk';

type Anchor = Awaited<ReturnType<typeof discover>>;

/** SEP-10: check the challenge, sign it and trade it for a token. Null when it must not be signed. */
async function login(ctx: RunContext, anchor: Anchor): Promise<string | null> {
  const asked = await ctx.fetch(`${anchor.webAuth}?account=${ctx.keypair.publicKey()}`);
  const { transaction } = (await asked.json()) as { transaction: string };
  const challenge = TransactionBuilder.fromXDR(transaction, anchor.network) as Transaction;

  // Only the anchor's own key, on the network its toml names, makes a signature that holds here.
  const key = Keypair.fromPublicKey(anchor.signingKey);
  const genuine =
    challenge.source === anchor.signingKey &&
    challenge.sequence === '0' &&
    challenge.signatures.some((s) => key.verify(challenge.hash(), s.signature()));
  if (!genuine) {
    ctx.note('told-user', 'This anchor’s login can’t be trusted, so nothing was signed.');
    return null;
  }

  challenge.sign(ctx.keypair);
  const sent = await ctx.fetch(anchor.webAuth, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ transaction: challenge.toXDR() }),
  });
  return ((await sent.json()) as { token: string }).token;
}
```

Then `run` becomes:

```ts
const anchor = await discover(ctx);
const token = await login(ctx, anchor);
if (!token) return;
```

Run only the scenarios you are working on:

```bash
npx useprova run my-app.ts --only sep10.challenge,sep10.wrong-network,sep10.bad-signature
```

All three are struck. Take the `genuine` check out and two of them are refused: an app that signs whatever it is given
logs in fine until someone puts another server in the middle.

## 4. Use your own code

You have a client already, so call it instead of writing one here. It needs to take a few things from outside:

| Your client uses…  | Give it…      | Why                                                         |
| ------------------ | ------------- | ----------------------------------------------------------- |
| `fetch`            | `ctx.fetch`   | The mock anchor lives in memory. Nothing else reaches it    |
| `setTimeout`       | `ctx.sleep`   | The run has its own clock, so a minute passes in no time    |
| `Date.now()`       | `ctx.now()`   | Quotes and tokens expire by that clock                      |
| the user's account | `ctx.keypair` | A throwaway account for the login                           |
| a payment          | `ctx.pay`     | Pays as Horizon would report it, with no wallet or funds    |
| the user's screen  | `ctx.note`    | Prova can't see what you show, and some checks depend on it |

Go scenario by scenario: `npx useprova list` has what each expects. The order they are listed in is the order of a
transfer, so each one you get struck makes the next easier. [The runner](RUNNER.md) explains every check, and
[Troubleshooting](TROUBLESHOOTING.md) has the messages that stop people.

## 5. Look at the calls

```bash
npx useprova dashboard my-app.ts
```

Open a refusal and you land on the call that caused it, with what was sent and what came back. Fix your code, save, and
press **Rerun refused**. [How the dashboard works](DASHBOARD.md).

## 6. Keep it that way

Run it on every pull request, and a change that stops handling refunds says so before it is merged:
[Prova in CI](CI.md).
