# Prova

**Every way an anchor can say no. On demand.**

Prova is an open-source mock Stellar anchor for teams integrating cross-border payments (SEP-31). Point
your app at it, script the failures a real anchor only shows you in production, and get a report of how
your integration held up.

Website: [useprova.dev](https://useprova.dev)

> Status: day 2 of 10. The mock anchor serves SEP-1, SEP-10, SEP-12 (KYC) and SEP-38 (quotes) and
> records every call. See [ROADMAP.md](ROADMAP.md).

## Quick start

```bash
pnpm install
cp .env.example .env
pnpm keys >> .env      # a fresh SEP-10 signing key and JWT secret
pnpm dev               # http://localhost:8080
```

Then, from any SEP-10 client:

| Endpoint                        | What it does                                                    |
| ------------------------------- | --------------------------------------------------------------- |
| `GET /.well-known/stellar.toml` | SEP-1: signing key, network and web auth endpoint               |
| `GET /auth?account=G…`          | SEP-10: a challenge signed by Prova (`memo` and `M…` supported) |
| `POST /auth`                    | SEP-10: exchange the signed challenge for a JWT                 |
| `GET /_prova/calls?sep=SEP-10`  | Prova only: every call your app made, newest first              |
| `GET /health`                   | Liveness, home domain, network and signing key                  |

SEP-12, the KYC server (`KYC_SERVER` in the toml). Every route needs a SEP-10 token:

| Endpoint                           | What it does                                                        |
| ---------------------------------- | ------------------------------------------------------------------- |
| `GET /sep12/customer`              | Status, the `fields` still needed and the `provided_fields`         |
| `PUT /sep12/customer`              | Send SEP-9 fields (JSON, form or multipart); answers `202 { id }`   |
| `PUT /sep12/customer/verification` | Confirm a field with `<field>_verification` (the code is `123456`)  |
| `PUT /sep12/customer/callback`     | Store the URL status changes go to                                  |
| `DELETE /sep12/customer/{account}` | Forget the account's customers (one memo, or all types without one) |

Customers are kept per account, memo and `type`: `sep31-sender` (the default) or `sep31-receiver`. A
customer is `NEEDS_INFO` until every required field is in, then `PROCESSING` for
`PROVA_KYC_PROCESSING_SECONDS`, then `ACCEPTED` or `REJECTED` (`PROVA_KYC_OUTCOME`).

SEP-38, the quote server (`ANCHOR_QUOTE_SERVER` in the toml). USDC against USD, PHP and MXN by default:

| Endpoint                | What it does                                                                  |
| ----------------------- | ----------------------------------------------------------------------------- |
| `GET /sep38/info`       | Assets, delivery methods and country codes                                    |
| `GET /sep38/prices`     | Indicative prices for a `sell_asset` and `sell_amount` (or the buy side)      |
| `GET /sep38/price`      | `total_price`, `price`, both amounts and the fee for one pair                 |
| `POST /sep38/quote`     | A firm quote with `expires_at` (SEP-10 token; `context=sep31`); answers `201` |
| `GET /sep38/quote/{id}` | The quote again, to the account that asked for it, even once it has expired   |

Assets use SEP-38's format: `stellar:USDC:G…` and `iso4217:PHP`. The fee is charged in the sell asset,
so `sell_amount - fee = price × buy_amount`. Prova's own `GET /_prova/customers` and `GET /_prova/quotes`
show what is stored, and `DELETE` on either clears it.

## Configuration

| Variable                       | Default               | What it does                                    |
| ------------------------------ | --------------------- | ----------------------------------------------- |
| `PROVA_KYC_PROCESSING_SECONDS` | `0`                   | How long a complete customer stays `PROCESSING` |
| `PROVA_KYC_OUTCOME`            | `ACCEPTED`            | `ACCEPTED` or `REJECTED` once processing ends   |
| `PROVA_QUOTE_TTL_SECONDS`      | `300`                 | Seconds from `POST /quote` to `expires_at`      |
| `PROVA_QUOTE_FEE_BPS`          | `50`                  | Fee in basis points of the sell amount          |
| `PROVA_USDC_ISSUER`            | Circle's testnet USDC | The USDC Prova quotes                           |
| `PROVA_FIAT_RATES`             | `PHP:58.25,MXN:18.40` | Fiat units per 1 USD; USD is always 1           |

See [.env.example](.env.example) for the SEP-10 settings. In code, `createApp` also takes `kyc` rules and a
`market`, held by reference, so a test (and, from Day 4, a scenario) can change an outcome, reject a
field, require verification or move a rate between two calls.

## How Prova differs from a real anchor

- **Test networks only.** The public network passphrase is refused at startup.
- **Strict by design.** Challenges expire exactly at their `maxTime` (the Stellar SDK allows five minutes
  of grace), and each signed challenge can be exchanged once.
- **Everything is recorded.** Each call keeps its SEP, status, timing, body and authenticated account,
  so later checks can judge what your app did.
- **Deterministic KYC.** A customer's status follows from its fields, the rules and the clock, never from
  chance, so the same run gives the same answers.
- **Firm means firm.** A quote keeps its price when the market moves, and `GET /quote/{id}` still answers
  after `expires_at`. SEP-31 (Day 3) refuses it from the exact second it expires.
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
```

Layout:

```
packages/anchor/   the mock anchor (Hono on Node)
  src/sep1/        stellar.toml
  src/sep10/       challenge, verify, token, replay guard, routes
  src/sep12/       SEP-9 fields, KYC rules, customer store, status, routes
  src/sep38/       decimals, assets, market, pricing, quote store, routes
  src/calls/       call recording
  src/auth/        requireAuth and SEP-10 subjects for protected routes
```

## Website

The landing page in `site/` is plain HTML and CSS, deployed by Vercel from this repo: every pull
request gets a preview and `main` goes to production at [useprova.dev](https://useprova.dev).
`vercel.json` serves `site/` as is, with no install or build step, so the deploy never touches the pnpm
workspace.

## License

MIT
