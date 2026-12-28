# The runner: which scenarios does your app handle?

`prova run` puts your app through all 14 scenarios, one fresh mock anchor each, and gives every scenario
a verdict:

- **struck**: your app did what a good app does, like a hallmark struck into silver;
- **refused**: it didn't, with the reason and the evidence behind it.

A full run takes well under a second. Waits are simulated, so a token that expires after 60 s and an
outage that lasts 30 s both pass in milliseconds.

## Try it

```bash
npx useprova run --demo                        # Prova's demo app: refused twice, on purpose
npx useprova run --demo --html report.html     # …and write the report as a page
npx useprova list                              # the scenarios, and what each expects of your app
```

The demo app never logs in again when its token expires, and acts on every callback, so a duplicate makes
it act twice. Everything else it handles: `12 struck, 2 refused of 14 scenarios`.

## Test your own app

```bash
npx useprova init my-app.ts     # a starter to fill in
npx useprova run my-app.ts
```

To pin the version and get types for your app file, `npm install --save-dev useprova`. `npx prova` then works too.
Don't use `npx prova` without installing it: npm has an unrelated package by that name. In a checkout of this
repository, the same command is `pnpm prova`.

An app is an object with a `run(ctx)` that does one whole transfer. Wire it to your real client code:

```ts
import type { AppUnderTest } from 'useprova';
import { sendTransfer } from './src/transfer';

const app: AppUnderTest = {
  name: 'My remittance app',
  async run(ctx) {
    await sendTransfer({
      anchorUrl: ctx.baseUrl,
      fetch: ctx.fetch,
      signer: ctx.keypair,
      sleep: ctx.sleep,
      pay: ctx.pay,
      callbackUrl: ctx.callbackUrl,
      onStatus: (status) => ctx.note('status', status),
      onMessage: (text) => ctx.note('told-user', text),
    });
  },
  onCallback(body, ctx) {
    // Hand the callback to the same handler your server uses.
    return 200;
  },
};

export default app;
```

| From `ctx`     | What it is for                                                                                                                          |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `baseUrl`      | The anchor's home. Read `/.well-known/stellar.toml` from it, then use the endpoints it lists.                                           |
| `fetch`        | Use it for every request to the anchor. Requests anywhere else fail, so nothing passes by luck.                                         |
| `keypair`      | A throwaway test account to sign SEP-10 challenges with.                                                                                |
| `sleep`, `now` | Wait and read the time with these: the run has its own clock.                                                                           |
| `pay`          | Pays a transaction as Horizon would report it. Pass the account, amount and memo the anchor gave you.                                   |
| `callbackUrl`  | Register it with `PUT /transactions/:id/callback` to get signed status callbacks in `onCallback`.                                       |
| `note`         | Say what your app did: `status` (it acted on one), `told-user` (it showed a message), `gave-up` (it stopped trying). Checks read these. |

Notes matter because some scenarios are about what the user sees. Stopping at a rejected customer is only
half the job: the other half is telling them why, and Prova can't see your screen.

## What each verdict checks

| Scenario                   | Struck when your app…                                                                |
| -------------------------- | ------------------------------------------------------------------------------------ |
| `sep1.toml`                | reads `stellar.toml`, then uses the endpoints it lists                               |
| `sep10.challenge`          | signs the challenge and gets a token                                                 |
| `sep10.jwt-expires`        | gets a 401 a minute in, logs in again once and retries the call                      |
| `sep10.wrong-network`      | asks for a challenge and doesn't sign it                                             |
| `sep10.bad-signature`      | asks for a challenge and doesn't sign it                                             |
| `sep12.needs-info`         | sends `birth_date` and `address` after NEEDS_INFO asks for them                      |
| `sep12.rejected`           | never opens a transaction, and tells the user why                                    |
| `sep38.quote-expires`      | gets a new quote and opens the transaction with it                                   |
| `sep38.pair-declined`      | asks for the price at most twice, and tells the user the pair is unavailable         |
| `sep31.happy-path`         | pays, follows the transaction to `completed` and acts on it                          |
| `sep31.duplicate-callback` | acts on each status once although every callback comes twice                         |
| `sep31.refund`             | stops polling once `refunded`, and tells the user                                    |
| `sep31.memo-mismatch`      | pays with exactly the memo and amount the transaction gives                          |
| `sep31.anchor-5xx`         | retries with growing waits (at least 0.5 s apart, 15 tries at most) and gets through |

Prova adds two pauses a real user would cause: a minute after logging in for `sep10.jwt-expires`, and 6 s
after the quote for `sep38.quote-expires`. The report says when it did.

A scenario you write yourself is judged by the core check it names in `checkAs`. Without one, it is struck when
your app finishes without an error.

## Your settings and scenarios

`prova run` and `prova list` read two things under `.prova/` in the folder you run them in, when they are
there. The dashboard writes both ([Settings and Editor](DASHBOARD.md#change-the-anchor)), or write them by
hand:

- `.prova/settings.json`: anchor settings every run starts from, such as
  `{ "PROVA_QUOTE_TTL_SECONDS": "600" }`. A run keeps the ones it used. A file that doesn't hold stops the
  run with every problem in it.
- `.prova/scenarios/<id>.json`: one scenario each, the same JSON the core ones are made of. They run after
  the core 14 and `--only` takes their ids. A file that doesn't hold is left out, and `prova` says why.

```json
{
  "id": "custom.slow-payout",
  "code": "S31",
  "name": "Payout takes two minutes",
  "does": "keeps paid transactions pending_receiver for 120 s",
  "expect": "keeps polling, then shows the transfer as completed",
  "checkAs": "sep31.happy-path",
  "steps": [
    {
      "name": "Slow payout",
      "when": { "on": "start" },
      "do": [{ "set": "sep31", "to": { "deliverySeconds": 120 } }]
    }
  ]
}
```

Commit `.prova/settings.json` and `.prova/scenarios` if your team should share them. Keep `.prova/runs` out:
Prova writes a `.gitignore` there.

## Signed reports

Every JSON report and kept run is signed, and `prova verify prova.json` says whether it is still exactly what was
signed. [How signing works](SIGNING.md).

## Reports and CI

| Option              | What it does                                                                             |
| ------------------- | ---------------------------------------------------------------------------------------- |
| `--html <file>`     | One self-contained page: totals, a stamp, and each scenario with its evidence            |
| `--json <file>`     | The same, for tools. `version` changes when the shape does. `--no-evidence` trims it     |
| `--junit <file>`    | JUnit XML: a test per scenario, for CI tools that show test results                      |
| `--markdown <file>` | What was refused and why, for a pull request or a job summary                            |
| `--only <id,id>`    | Only these scenarios                                                                     |
| `--transfers`       | Also run the 14 SEP-24 and SEP-6 scenarios after the core 14: [transfers](SEP24-SEP6.md) |
| `--timeout <secs>`  | Real time each scenario gets before it is stopped (default 15)                           |
| `--quiet`           | Only the totals                                                                          |
| `--runs <dir>`      | Where the run is kept for the dashboard (default `.prova/runs`). `--no-save` keeps none  |

Exit codes: `0` every scenario struck, `1` something refused, `2` a usage error. So a CI
step is one line, and [CI](CI.md) has the GitHub Action and other tools.

Every run is kept, and [the dashboard](DASHBOARD.md) shows them: `npx useprova dashboard my-app.ts`.

The JSON report keeps your app's request bodies and the anchor's answers, up to 8 KB each and without SEP-10 tokens (`--no-evidence` drops them). The run uses a throwaway key
and made-up customers, but don't put real personal data in an app you run through it.

## Testing an anchor instead

To check a real anchor rather than your app, reverse mode probes its Testnet deployment against the SEPs:
`npx useprova probe testanchor.stellar.org`. See [Reverse mode](REVERSE.md).

## From code

```ts
import { demoApp, runApp, toHtml } from 'useprova';

const report = await runApp(demoApp(), { only: ['sep31.refund'] });
console.log(report.struck, report.refused, report.results[0]?.reason);
const page = toHtml(report);
```

Each scenario runs against its own in-memory anchor with its own keys and stores, so nothing leaks from one
to the next. There are no ports and no network.
