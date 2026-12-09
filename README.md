# Prova

**Every way an anchor can say no. On demand.**

Prova is an open-source mock Stellar anchor for teams integrating cross-border payments (SEP-31). Point
your app at it, script the failures a real anchor only shows you in production, and get a report of how
your integration held up.

[useprova.dev](https://useprova.dev) · [Roadmap](ROADMAP.md) · MIT

> **Status: day 2 of 10.** The mock anchor serves SEP-1, SEP-10, SEP-12 (KYC) and SEP-38 (quotes) and
> records every call. SEP-31 payments arrive on day 3, scripted scenarios on day 4 and the `prova` CLI on
> day 5.

## Why Prova

Real anchors almost never fail in a sandbox. Their testnets say yes: the KYC passes, the quote is fresh,
the payment lands. Then in production a receiver gets rejected, a quote expires mid-flow or a callback
never comes, and your app meets that path for the first time with real money in it.

Prova is an anchor that says no when you tell it to:

- **KYC that pushes back.** Customers that need more info, sit in processing, or get rejected, per
  account or per customer type.
- **Quotes that expire on the second.** Firm SEP-38 quotes with an exact `expires_at`, and rates you can
  move between two calls.
- **Strict SEP-10.** Challenges that expire on time and can be exchanged once.
- **A record of everything.** Every request your app makes, with status, timing and body, so a check can
  say exactly where your integration went wrong.

## How it works

```
  your app  ──── SEP-1 · SEP-10 · SEP-12 · SEP-38 (SEP-31 on day 3) ────▶  Prova mock anchor
     ▲                                                                       │  rules: KYC, market, clock
     │                                                                       │  records every call
     └────────────── report: what held up, what broke (day 5) ◀──────────────┘
```

Your app talks to Prova exactly as it would to a real anchor: it reads `stellar.toml`, logs in with
SEP-10, sends KYC and asks for quotes. Prova answers from rules you control (config, code or, from day 4,
a scenario) and keeps every call so the run can be judged afterwards.

## Quick start

Needs Node 22+ and pnpm.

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

### 4. See what your app sent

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
      "requestBody": "{\"context\":\"sep31\",…}"
    }
  ]
}
```

Filter with `?sep=SEP-12`, and clear the log with `DELETE /_prova/calls` between runs.

## Use it in your tests

The anchor is a plain [Hono](https://hono.dev) app, so tests can run it in-process with no ports and no
network. Rules, the market and the clock are held by reference: change them between two calls and the
next request sees it. This example runs in CI as
[`test/readme.test.ts`](packages/anchor/test/readme.test.ts):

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

Prova's own inspection API, not part of any SEP:

| Endpoint                                  | What it does                                            |
| ----------------------------------------- | ------------------------------------------------------- |
| `GET /_prova/calls`                       | Every call your app made, newest first (`sep`, `limit`) |
| `GET /_prova/customers`                   | Stored SEP-12 customers, each with its current status   |
| `GET /_prova/quotes`                      | Stored SEP-38 quotes                                    |
| `DELETE /_prova/{calls,customers,quotes}` | Clear one of them                                       |

## Configuration

Set in `.env` (see [.env.example](.env.example)):

| Variable                       | Default                 | What it does                                               |
| ------------------------------ | ----------------------- | ---------------------------------------------------------- |
| `PORT`                         | `8080`                  | Port the anchor listens on                                 |
| `PROVA_PUBLIC_URL`             | `http://localhost:8080` | Where clients reach it; its host is the SEP-10 home domain |
| `PROVA_SIGNING_SECRET`         | from `pnpm keys`        | SEP-10 signing key (never logged)                          |
| `PROVA_JWT_SECRET`             | from `pnpm keys`        | Secret the SEP-10 JWTs are signed with                     |
| `PROVA_NETWORK_PASSPHRASE`     | Stellar testnet         | Any test network; the public network is refused            |
| `PROVA_JWT_TTL_SECONDS`        | `86400`                 | How long a SEP-10 token lasts                              |
| `PROVA_CHALLENGE_TTL_SECONDS`  | `900`                   | How long a SEP-10 challenge can be signed for              |
| `PROVA_KYC_PROCESSING_SECONDS` | `0`                     | How long a complete customer stays `PROCESSING`            |
| `PROVA_KYC_OUTCOME`            | `ACCEPTED`              | `ACCEPTED` or `REJECTED` once processing ends              |
| `PROVA_QUOTE_TTL_SECONDS`      | `300`                   | Seconds from `POST /quote` to `expires_at`                 |
| `PROVA_QUOTE_FEE_BPS`          | `50`                    | Fee in basis points of the sell amount                     |
| `PROVA_USDC_ISSUER`            | Circle's testnet USDC   | The USDC Prova quotes                                      |
| `PROVA_FIAT_RATES`             | `PHP:58.25,MXN:18.40`   | Fiat units per 1 USD; USD is always 1                      |

## How Prova differs from a real anchor

- **Test networks only.** The public network passphrase is refused at startup.
- **Strict by design.** Challenges expire exactly at their `maxTime` (the Stellar SDK allows five minutes
  of grace), and each signed challenge can be exchanged once.
- **Everything is recorded.** Each call keeps its SEP, status, timing, body and authenticated account,
  so later checks can judge what your app did.
- **Deterministic KYC.** A customer's status follows from its fields, the rules and the clock, never from
  chance, so the same run gives the same answers.
- **Firm means firm.** A quote keeps its price when the market moves, and `GET /quote/{id}` still answers
  after `expires_at`. SEP-31 (day 3) refuses it from the exact second it expires.
- **SEP-38 says 403.** Quote routes answer a missing or bad token with `403`, as SEP-38 asks; SEP-12
  answers `401`.
- **Master-key SEP-10 only, for now.** Accounts with extra signers or thresholds come later. Contract
  accounts (`C…`, SEP-45) are refused with a clear error.

## Roadmap

| Day | What ships                                                         |     |
| --- | ------------------------------------------------------------------ | --- |
| 1   | Workspace, mock anchor, SEP-1 and SEP-10, call recording           | ✅  |
| 2   | SEP-12 customers and SEP-38 quotes                                 | ✅  |
| 3   | SEP-31 transactions, Horizon payment matching, signed callbacks    |     |
| 4   | Scenario engine and the 14 core scenarios                          |     |
| 5   | Runner, checks and the `prova` CLI, with JSON and HTML reports     |     |
| 6–7 | Web app: runs, call inspector, scenarios, settings, run comparison |     |
| 8   | Browser extension                                                  |     |
| 9   | Signed reports, verify page, share links, GitHub Action            |     |
| 10  | Launch                                                             |     |

Details in [ROADMAP.md](ROADMAP.md).

## Development

```bash
pnpm test          # Vitest
pnpm typecheck
pnpm lint
pnpm format:check
```

```
packages/anchor/   the mock anchor (Hono on Node)
  src/sep1/        stellar.toml
  src/sep10/       challenge, verify, token, replay guard, routes
  src/sep12/       SEP-9 fields, KYC rules, customer store, status, routes
  src/sep38/       decimals, assets, market, pricing, quote store, routes
  src/calls/       call recording
  src/auth/        requireAuth and SEP-10 subjects for protected routes
site/              the landing page at useprova.dev
```

## Website

The landing page in `site/` is plain HTML and CSS, deployed by Vercel from this repo: every pull
request gets a preview and `main` goes to production at [useprova.dev](https://useprova.dev).
`vercel.json` serves `site/` as is, with no install or build step, so the deploy never touches the pnpm
workspace.

## License

MIT
