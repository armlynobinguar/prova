# Prova guide

Everything you need to run Prova, point an app at it and use it in tests. Back to the [README](../README.md).

- [Quick start](#quick-start)
- [Walkthrough](#walkthrough)
- [Use it in your tests](#use-it-in-your-tests)
- [Endpoints](#endpoints)
- [Configuration](#configuration)
- [How Prova differs from a real anchor](#how-prova-differs-from-a-real-anchor)
- [Development](#development)
- [Website](#website)

## Quick start

Needs Node 22+. To put an app of yours through the scenarios, begin with [Getting started](START.md): this guide is about
the anchor itself.

```bash
npx useprova anchor            # http://localhost:8080, with its playground at /playground
npx useprova keys >> .env      # optional: keep one signing key, so tokens outlive a restart
```

It reads [its settings](#configuration) from the environment and from `.env`. Or from a checkout of this repository, with
pnpm:

```bash
pnpm install
cp .env.example .env
pnpm keys >> .env      # a fresh SEP-10 signing key and JWT secret
pnpm dev               # http://localhost:8080
```

Check it's up and read its `stellar.toml`:

```bash
curl http://localhost:8080/health
curl http://localhost:8080/.well-known/stellar.toml
```

```toml
NETWORK_PASSPHRASE="Test SDF Network ; September 2015"
SIGNING_KEY="GDBV…"
WEB_AUTH_ENDPOINT="http://localhost:8080/auth"
KYC_SERVER="http://localhost:8080/sep12"
ANCHOR_QUOTE_SERVER="http://localhost:8080/sep38"
```

## Playground

Open <http://localhost:8080/playground> (or just <http://localhost:8080>), or
[useprova.dev/playground](https://useprova.dev/playground) without installing anything. **Run all steps** walks a
whole SEP-31 transfer: discover the anchor, log in with SEP-10, register a sender and a receiver over SEP-12, take a
SEP-38 quote, open the transaction, pay it and watch it complete. Each step says what a real integration must check.

Then try the requests yourself:

- **Requests** lists every request of a transfer. Open one, change its method, URL, params, headers or body, and
  send it (Ctrl or ⌘ + Enter). The answer shows its status, time, size, headers and body.
- **Variables** such as `{{token}}` and `{{quote_id}}` are filled in by earlier answers, and you can type your own.
  One that is empty is marked, with the request that fills it and a button that sends everything it takes.
- **Scenarios** makes the anchor fail one of its 14 ways, for the guided run and for requests you send.
- **Checks** holds each request against the SEPs, before and after you send it. They are the same checks as in
  [Prova for DevTools](EXTENSION.md).
- **Copy as** gives a curl, a TypeScript script that gets to the request by itself, or a Prova test with the
  scenario that was running.
- **History** keeps what you sent.
- **Terminal** does all of it from the keyboard: see below.

### The terminal

The **Terminal** tab is a small shell for the page's anchor. It shares everything with the rest of the playground: what
you send there shows up in the history, and the variables it fills are the same ones.

```bash
run                                        # the whole transfer
send transfer --fill                       # one request, with whatever it needs first
send quote sell_amount=250 | jq -r .price  # changed for once; field= leaves a field out
scenario rejected                          # make the anchor fail; scenario stop puts it right
checks                                     # what the SEPs say of the last request
curl /sep12/customer -H "Authorization: Bearer $TOKEN"
QUOTE_ID=$(send quote | jq -r .id) && curl /sep38/quote/$QUOTE_ID -H "Authorization: Bearer $TOKEN"
```

<img src="images/terminal.png" alt="The terminal: a scenario started, a request sent with what it needed, its checks, and a curl refused with 401" />

`help` lists every command. You can paste what **Copy as** gives for curl, over as many lines as it takes.

It is not a full shell. It has no files, `jq` only follows paths such as `.assets[0].asset`, and `curl` takes `-X`, `-H`,
`-d`, `--json`, `-G` and `-i`. It reaches the page's anchor and nothing else. What you typed and what it wrote are gone
when you reload, as either can have your token in it. For runs of your own app, use the [`prova`
command](RUNNER.md) on your computer.

What it does and doesn't do with your data:

- Requests go to the anchor the page came from and nowhere else. On the site that anchor runs in your tab, and
  sends no callbacks out of it.
- The test account is a fresh key that holds no funds. The payment goes through `POST /_prova/payments`, so nothing
  touches a real network.
- History (the last 40 requests, long answers cut short) and your edits stay in the tab's `sessionStorage` until you
  close it, without tokens, signed challenges or secret keys. **Clear history** and **Start over** empty it.
- Copied code has `$TOKEN` in place of your token, or logs in by itself.

A scenario changes the anchor for everyone who uses it, so stop it when you are done. `pnpm dev` builds the page
first; on its own it is `pnpm build:playground`. The playground's own files stay out of `/_prova/calls`; the SEP calls
it makes are recorded like any app's.

## Walkthrough

### 1. Log in with SEP-10

Any SEP-10 client works. Here it is with `@stellar/stellar-sdk`. The account doesn't need to exist or be
funded:

```ts
import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk';

const ANCHOR = 'http://localhost:8080';
const client = Keypair.random();

// Ask for a challenge, sign it, trade it for a JWT.
const { transaction, network_passphrase } = await fetch(`${ANCHOR}/auth?account=${client.publicKey()}`).then(
  (r) => r.json(),
);

const tx = TransactionBuilder.fromXDR(transaction, network_passphrase);
tx.sign(client);

const { token } = await fetch(`${ANCHOR}/auth`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ transaction: tx.toXDR() }),
}).then((r) => r.json());
```

The examples below use it as `$TOKEN`.

### 2. Send KYC with SEP-12

```bash
curl -X PUT http://localhost:8080/sep12/customer \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"first_name":"Ana","last_name":"Reyes","email_address":"ana@example.com"}'
# {"id":"9d77b658-…"}

curl http://localhost:8080/sep12/customer -H "Authorization: Bearer $TOKEN"
# {"id":"9d77b658-…","status":"ACCEPTED","provided_fields":{"first_name":{…,"status":"ACCEPTED"},…}}
```

Leave a required field out and the status is `NEEDS_INFO`, with the missing `fields` listed. Set
`PROVA_KYC_OUTCOME=REJECTED` (or a rule in code, below) and complete customers are rejected instead.

### 3. Get a quote with SEP-38

```bash
USDC=stellar:USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5

curl -X POST http://localhost:8080/sep38/quote \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d "{\"context\":\"sep31\",\"sell_asset\":\"$USDC\",\"buy_asset\":\"iso4217:PHP\",
       \"sell_amount\":\"100\",\"buy_delivery_method\":\"bank_account\",\"country_code\":\"PHL\"}"
```

```json
{
  "id": "ac6febcb-…",
  "expires_at": "2026-12-09T15:33:58.200Z",
  "price": "0.017167382",
  "sell_amount": "100",
  "buy_amount": "5795.87",
  "fee": { "total": "0.5000856", "asset": "stellar:USDC:GBBD…" }
}
```

100 USDC, less the 0.5% fee, buys 5,795.87 PHP at the default 58.25 PHP per USD. The quote is good for
`PROVA_QUOTE_TTL_SECONDS` (five minutes by default).

### 4. Send the money with SEP-31

Register a receiver the same way as the sender (`"type":"sep31-receiver"` with `first_name`, `last_name`,
`bank_account_number` and `bank_number`), then open the transaction with both ids and the quote:

```bash
curl -X POST http://localhost:8080/sep31/transactions \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"amount":"100","asset_code":"USDC","sender_id":"9d77b658-…","receiver_id":"4be1…","quote_id":"ac6febcb-…"}'
```

```json
{
  "id": "5c1e…",
  "stellar_account_id": "GBHX…",
  "stellar_memo_type": "id",
  "stellar_memo": "8410429133812263407"
}
```

Pay `amount` to `stellar_account_id` with that ID memo. With `PROVA_WATCH_PAYMENTS=true` Prova sees the
payment on Horizon; without it, tell Prova the payment arrived:

```bash
curl -X POST http://localhost:8080/_prova/payments -H 'content-type: application/json' \
  -d '{"memo":"8410429133812263407","amount":"100"}'
```

The transaction goes `pending_sender` → `pending_receiver` (for `PROVA_DELIVERY_SECONDS`) → `completed`.
A payment for the wrong amount or asset turns it to `error` with a `status_message` saying why. An unpaid
transaction expires when its quote does. Set a callback URL with `PUT /sep31/transactions/{id}/callback`
and Prova POSTs `{ "transaction": … }` on every change, signed with its `SIGNING_KEY`:
`Signature: t=<timestamp>, s=<base64 of sign("<timestamp>.<your host>.<body>")>`. `verifyCallback` in
`@prova/anchor` checks one the way your server should.

### 5. See what your app sent

```bash
curl 'http://localhost:8080/_prova/calls?limit=3'
```

```json
{
  "calls": [
    {
      "method": "POST",
      "path": "/sep38/quote",
      "sep": "SEP-38",
      "status": 201,
      "durationMs": 1,
      "account": "GA5J…",
      "requestBody": "{\"context\":\"sep31\",…}",
      "responseBody": "{\"id\":\"…\",\"expires_at\":…}"
    }
  ]
}
```

Bodies are cut at 8 KB, and SEP-10 tokens are left out of the answers. Filter with `?sep=SEP-12`, and clear the log with `DELETE /_prova/calls` between runs.

## Use it in your tests

The anchor is a plain [Hono](https://hono.dev) app, so tests can run it in-process with no ports and no
network. Rules, the market and the clock are held by reference: change them between two calls and the
next request sees it. This example runs in CI as
[`test/readme.test.ts`](../packages/anchor/test/readme.test.ts):

```ts
import { Keypair } from '@stellar/stellar-sdk';
import { createApp, defaultKycRules, loadConfig, marketFromConfig } from '@prova/anchor';

let now = Date.now();
const config = loadConfig({
  PROVA_PUBLIC_URL: 'http://localhost:8080',
  PROVA_SIGNING_SECRET: Keypair.random().secret(),
  PROVA_JWT_SECRET: 'x'.repeat(48),
});
const kyc = defaultKycRules();
const market = marketFromConfig(config);
const app = createApp({ config, kyc, market, now: () => now });
const token = await login(app, Keypair.random()); // step 1's SEP-10 flow, sent with app.request

// The compliance desk turns every receiver down.
kyc.outcomeByType['sep31-receiver'] = { status: 'REJECTED', message: 'Receiver failed screening' };

// The peso moves. Firm quotes already issued keep their price.
market.assets.find((a) => a.asset === 'iso4217:PHP')!.perUsd = '60';

// Time passes: quotes expire on the second the clock passes expires_at.
now += 6 * 60 * 1000;

await app.request('/sep12/customer?type=sep31-receiver', { headers: { authorization: `Bearer ${token}` } });
// → { status: 'REJECTED', message: 'Receiver failed screening' }
```

`@prova/anchor` isn't on npm yet; until it is, run Prova from this repo. Other rules include
`rejectFields` (reject a field's first value), `verifyFields` (demand a verification code),
`extraRequired` fields and `processingSeconds`.

## Scenarios

A scenario is a script of steps that change the anchor's rules while your app runs against it. Each step
fires once, when its trigger happens: at the start, on the nth request to a path, when a SEP-31
transaction reaches a status, or a number of seconds in. Stopping the scenario puts every rule back.

Start one with `POST /_prova/scenarios/{id}/start`, stop it with `DELETE /_prova/scenarios/active`.
`GET /_prova/scenarios/log` shows each step that fired, when, and what it changed: the evidence a check
cites. The 14 core scenarios:

| Id                         | Prova…                                                  | A good app…                          |
| -------------------------- | ------------------------------------------------------- | ------------------------------------ |
| `sep1.toml`                | serves a valid stellar.toml                             | reads its endpoints and signing key  |
| `sep10.challenge`          | issues a challenge and a token for it                   | signs the challenge and gets a JWT   |
| `sep10.jwt-expires`        | issues tokens that expire after 60 s                    | re-authenticates once and carries on |
| `sep10.wrong-network`      | builds the challenge for futurenet while naming testnet | refuses to sign the challenge        |
| `sep10.bad-signature`      | signs the challenge with a key that isn't `SIGNING_KEY` | refuses to sign the challenge        |
| `sep12.needs-info`         | asks senders for birth date and address                 | reads `NEEDS_INFO` and sends them    |
| `sep12.rejected`           | answers `REJECTED` for every complete customer          | stops and tells the user why         |
| `sep38.quote-expires`      | expires quotes 5 s after they are made                  | asks for a new quote                 |
| `sep38.pair-declined`      | has no price for USDC to the first fiat currency        | shows the pair as unavailable        |
| `sep31.happy-path`         | completes the transfer once it is paid                  | shows it as completed                |
| `sep31.duplicate-callback` | sends every status callback twice                       | acts on each status once             |
| `sep31.refund`             | takes the payment, then fails the payout and refunds it | stops polling at `refunded`          |
| `sep31.memo-mismatch`      | matches a payment only by its exact memo and amount     | pays with the memo it was given      |
| `sep31.anchor-5xx`         | answers 503 on SEP-31 for 30 s from the first POST      | backs off and retries                |

In a test, `createAnchor` returns the engine as `scenarios`: call `scenarios.start('sep31.refund')`, and
`scenarios.tick()` after moving the clock for timer steps. Pass your own `scenarios` to `createAnchor` to
script others with the same steps.

To run your app through all of them and get a verdict for each, use the [runner](RUNNER.md): `npx useprova run
my-app.ts`.

Deposits and withdrawals have 14 scenarios of their own, listed apart under `transfers`:
[SEP-24 and SEP-6](SEP24-SEP6.md).

## Endpoints

| Endpoint                        | What it does                                                    |
| ------------------------------- | --------------------------------------------------------------- |
| `GET /.well-known/stellar.toml` | SEP-1: signing key, network, auth, KYC and quote servers, USDC  |
| `GET /auth?account=G…`          | SEP-10: a challenge signed by Prova (`memo` and `M…` supported) |
| `POST /auth`                    | SEP-10: exchange the signed challenge for a JWT                 |
| `GET /health`                   | Liveness, home domain, network and signing key                  |

SEP-12, the KYC server (`KYC_SERVER` in the toml). Every route needs a SEP-10 token:

| Endpoint                           | What it does                                                        |
| ---------------------------------- | ------------------------------------------------------------------- |
| `GET /sep12/customer`              | Status, the `fields` still needed and the `provided_fields`         |
| `PUT /sep12/customer`              | Send SEP-9 fields (JSON, form or multipart); answers `202 { id }`   |
| `PUT /sep12/customer/verification` | Confirm a field with `<field>_verification` (the code is `123456`)  |
| `PUT /sep12/customer/callback`     | Store the URL status changes go to                                  |
| `DELETE /sep12/customer/{account}` | Forget the account's customers (one memo, or all types without one) |

Customers are kept per account, memo and `type`: `sep31-sender` (the default; needs `first_name`,
`last_name`, `email_address`) or `sep31-receiver` (needs `first_name`, `last_name`,
`bank_account_number`, `bank_number`). A customer is `NEEDS_INFO` until every required field is in, then
`PROCESSING` for `PROVA_KYC_PROCESSING_SECONDS`, then `ACCEPTED` or `REJECTED`.

SEP-38, the quote server (`ANCHOR_QUOTE_SERVER` in the toml). USDC against USD, PHP and MXN by default:

| Endpoint                | What it does                                                                  |
| ----------------------- | ----------------------------------------------------------------------------- |
| `GET /sep38/info`       | Assets, delivery methods and country codes                                    |
| `GET /sep38/prices`     | Indicative prices for a `sell_asset` and `sell_amount` (or the buy side)      |
| `GET /sep38/price`      | `total_price`, `price`, both amounts and the fee for one pair                 |
| `POST /sep38/quote`     | A firm quote with `expires_at` (SEP-10 token; `context=sep31`); answers `201` |
| `GET /sep38/quote/{id}` | The quote again, to the account that asked for it, even once it has expired   |

Assets use SEP-38's format: `stellar:USDC:G…` and `iso4217:PHP`. The fee is charged in the sell asset,
so `sell_amount - fee = price × buy_amount`.

SEP-31, the direct payment server (`DIRECT_PAYMENT_SERVER` in the toml). Everything but `/info` needs a
SEP-10 token:

| Endpoint                                | What it does                                                          |
| --------------------------------------- | --------------------------------------------------------------------- |
| `GET /sep31/info`                       | USDC limits, quotes supported or required, the SEP-12 types it needs  |
| `POST /sep31/transactions`              | Open a transaction; answers `201` with the account and ID memo to pay |
| `GET /sep31/transactions/{id}`          | Status, amounts, fee, `status_eta`, payment and payout references     |
| `PUT /sep31/transactions/{id}/callback` | Where signed status callbacks go; sends the current status at once    |

A missing or not-yet-complete customer answers `400 { "error": "customer_info_needed", "type": … }`.
Customers still `PROCESSING` or `REJECTED`, amounts outside the limits, and quotes that expired, belong to
someone else or don't match the amount are refused with a message that says which.

The SEP endpoints answer web pages on any origin (CORS), as the SEPs ask.

Prova's own inspection API, not part of any SEP. Web pages on other origins can't read it:

| Endpoint                                                                  | What it does                                            |
| ------------------------------------------------------------------------- | ------------------------------------------------------- |
| `GET /_prova/calls`                                                       | Every call your app made, newest first (`sep`, `limit`) |
| `GET /_prova/customers`                                                   | Stored SEP-12 customers, each with its current status   |
| `GET /_prova/quotes`                                                      | Stored SEP-38 quotes                                    |
| `GET /_prova/transactions`                                                | SEP-31 transactions with their full status history      |
| `POST /_prova/payments`                                                   | Pretend a payment arrived (`memo`, `amount`, `asset`)   |
| `GET /_prova/payments`                                                    | Every payment seen, matched, mismatched or not          |
| `GET /_prova/callbacks`                                                   | Every callback sent and what the receiver answered      |
| `DELETE /_prova/{calls,customers,quotes,transactions,payments,callbacks}` | Clear one of them                                       |
| `GET /_prova/scenarios`                                                   | The scenarios, and the one running                      |
| `POST /_prova/scenarios/{id}/start`                                       | Start one, stopping any other                           |
| `DELETE /_prova/scenarios/active`                                         | Stop it and put every rule back                         |
| `GET /_prova/scenarios/log`                                               | Each step that fired and what it changed                |

## Configuration

Set in `.env` (see [.env.example](../.env.example)):

| Variable                       | Default                 | What it does                                           |
| ------------------------------ | ----------------------- | ------------------------------------------------------ |
| `PORT`                         | `8080`                  | Port the anchor listens on                             |
| `PROVA_PUBLIC_URL`             | `http://localhost:8080` | Where clients reach it                                 |
| `PROVA_HOME_DOMAIN`            | that URL's host         | The SEP-10 home domain, to stand in for another anchor |
| `PROVA_SIGNING_SECRET`         | from `prova keys`       | SEP-10 signing key (never logged)                      |
| `PROVA_JWT_SECRET`             | from `prova keys`       | Secret the SEP-10 JWTs are signed with                 |
| `PROVA_NETWORK_PASSPHRASE`     | Stellar testnet         | Any test network; the public network is refused        |
| `PROVA_JWT_TTL_SECONDS`        | `86400`                 | How long a SEP-10 token lasts                          |
| `PROVA_CHALLENGE_TTL_SECONDS`  | `900`                   | How long a SEP-10 challenge can be signed for          |
| `PROVA_KYC_PROCESSING_SECONDS` | `0`                     | How long a complete customer stays `PROCESSING`        |
| `PROVA_KYC_OUTCOME`            | `ACCEPTED`              | `ACCEPTED` or `REJECTED` once processing ends          |
| `PROVA_QUOTE_TTL_SECONDS`      | `300`                   | Seconds from `POST /quote` to `expires_at`             |
| `PROVA_QUOTE_FEE_BPS`          | `50`                    | Fee in basis points of the sell amount                 |
| `PROVA_USDC_ISSUER`            | Circle's testnet USDC   | The USDC Prova quotes                                  |
| `PROVA_FIAT_RATES`             | `PHP:58.25,MXN:18.40`   | Fiat units per 1 USD; USD is always 1                  |
| `PROVA_RECEIVING_ACCOUNT`      | the signing account     | Where senders pay SEP-31 transactions                  |
| `PROVA_SEP31_MIN_AMOUNT`       | `1`                     | Smallest `amount` accepted, in USDC                    |
| `PROVA_SEP31_MAX_AMOUNT`       | `10000`                 | Largest `amount` accepted, in USDC                     |
| `PROVA_DELIVERY_SECONDS`       | `0`                     | How long a paid transaction stays `pending_receiver`   |
| `PROVA_HORIZON_URL`            | Stellar testnet Horizon | Where payments are read from                           |
| `PROVA_WATCH_PAYMENTS`         | `false`                 | Poll Horizon; off, pay through `POST /_prova/payments` |

## How Prova differs from a real anchor

- **Test networks only.** The public network passphrase is refused at startup.
- **Strict by design.** Challenges expire exactly at their `maxTime` (the Stellar SDK allows five minutes
  of grace), and each signed challenge can be exchanged once.
- **Everything is recorded.** Each call keeps its SEP, status, timing, body and authenticated account,
  so later checks can judge what your app did.
- **Deterministic KYC.** A customer's status follows from its fields, the rules and the clock, never from
  chance, so the same run gives the same answers.
- **Firm means firm.** A quote keeps its price when the market moves, and `GET /quote/{id}` still answers
  after `expires_at`. SEP-31 refuses it from the exact second it expires, and an unpaid transaction
  expires with its quote.
- **Exact payments.** A payment must carry the ID memo and the exact amount and asset; anything else is
  logged with the reason, and a wrong amount fails the transaction (a scenario can accept it instead).
- **SEP-38 says 403.** Quote routes answer a missing or bad token with `403`, as SEP-38 asks; SEP-12
  answers `401`.
- **Master-key SEP-10 only, for now.** Accounts with extra signers or thresholds come later. Contract
  accounts (`C…`, SEP-45) are refused with a clear error.

## Development

```bash
pnpm test          # Vitest
pnpm typecheck
pnpm lint
pnpm format:check
pnpm build:playground && pnpm e2e   # the playground in a real browser, desktop and phone
pnpm e2e:extension                  # the extension in Chromium
pnpm build:site && pnpm check:site  # useprova.dev as built: every page, link and section
```

`pnpm e2e` starts its own anchor with throwaway keys on port 8091 (`PROVA_E2E_PORT` to change it) and
drives the playground with Playwright. Locally it uses your installed Chrome; CI installs Chromium and
keeps the report when a test fails.

```
packages/anchor/   the mock anchor (Hono on Node)
  src/sep1/        stellar.toml
  src/sep10/       challenge, verify, token, replay guard, routes
  src/sep12/       SEP-9 fields, KYC rules, customer store, status, routes
  src/sep38/       decimals, assets, market, pricing, quote store, routes
  src/calls/       call recording
  src/auth/        requireAuth and SEP-10 subjects for protected routes
  src/sep31/       transactions, payout desk, rules, routes
  src/payments/    payment matching and the Horizon watcher
  src/callbacks/   signed callbacks and their log
packages/playground/ the playground at /playground
  src/flow/        the guided run's steps, usable without a browser
  src/bench/       requests by hand: variables, history, scenarios, copied code
  src/ui/          the page
  e2e/             Playwright tests
packages/checks/    what each SEP asks of a call, shared by the playground and the extension
packages/brand/     the colours, type and header the pages share
packages/extension/ the Chrome extension, see EXTENSION.md
apps/docs/          the guides in docs/ as pages of the site
site/              the landing page at useprova.dev
```

## Run it with Docker

The image builds the playground and runs the anchor, for a network anchor your app (or a CI job) can
call without Node installed:

```bash
docker build -t prova .
docker run --rm prova keys > prova.env       # a throwaway signing key and JWT secret
docker run -p 8080:8080 --env-file prova.env prova
```

Every setting in [Configuration](#configuration) works as an `-e` flag, e.g.
`-e PROVA_PUBLIC_URL=https://prova.example.test -e PROVA_DELIVERY_SECONDS=30`. The container answers
`/health` for its health check and runs as the unprivileged `node` user. State lives in memory, so a
restart starts clean.

## Website

[useprova.dev](https://useprova.dev) is built by Vercel from this repo with `pnpm build:site`: the
landing page from `site/`, [the playground](https://useprova.dev/playground),
[sample runs](https://useprova.dev/runs) made during the build, and [these guides](https://useprova.dev/docs). Every
pull request gets a preview and `main` goes to production, where a workflow checks every page once it is up.

A new guide is a Markdown file in `docs/`, named in capitals. Its place in the list is set in
`apps/docs/src/pages.mjs`. The headers every page is sent with, its content security policy among them, are in
`vercel.json`, and the browser tests serve the site with the same ones.

The site has no server behind it, so its playground runs a sandbox: the real anchor code, started
inside the visitor's tab with fresh keys. Every visitor gets a private anchor, nothing leaves the
browser, and closing the tab forgets it all. Curls copied there point at `http://localhost:8080`, for a
Prova of your own. To point an app at Prova over the network, run it locally or with Docker.

```bash
pnpm build:site      # writes dist-site/, what Vercel publishes
```
