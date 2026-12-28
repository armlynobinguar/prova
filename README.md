<div align="center">

<img src="docs/images/hero.png" alt="Prova: every way an anchor can say no, on demand" width="720" />

# Prova

**Every way an anchor can say no. On demand.** A mock Stellar anchor you control, for testing SEP-31
integrations before real money moves.

[**useprova.dev**](https://useprova.dev) · [Get started](docs/START.md) · [Docs](https://useprova.dev/docs) · [How it says no](#how-prova-says-no) · [Roadmap](#roadmap)

[![Built on Stellar](https://img.shields.io/badge/built%20on-Stellar-0b1716?logo=stellar&logoColor=d7ff3a)](https://stellar.org)
[![SEPs](https://img.shields.io/badge/SEP-1%20·%206%20·%2010%20·%2012%20·%2024%20·%2031%20·%2038-0b1716)](https://github.com/stellar/stellar-protocol/tree/master/ecosystem)
[![Test networks only](https://img.shields.io/badge/networks-test%20only-0b1716)](docs/GUIDE.md#how-prova-differs-from-a-real-anchor)
[![License: MIT](https://img.shields.io/badge/license-MIT-0b1716)](#license)

</div>

---

## Why Prova

Real anchors almost never fail in a sandbox. Their testnets say yes: the KYC passes, the quote is fresh,
the payment lands.

Then in production a receiver gets rejected, a quote expires halfway through a transfer or a callback
never comes, and your app meets that path for the first time with someone's money in it.

Prova is an anchor that says no when you tell it to. Point your app at it, script the failures, and see
exactly how your integration held up.

## See it

<table>
  <tr>
    <td width="50%"><img src="docs/images/kyc.png" alt="SEP-12: a rule rejects every receiver, and GET /sep12/customer answers REJECTED with the message 'Receiver failed screening'" /><p align="center"><b>KYC that pushes back</b></p></td>
    <td width="50%"><img src="docs/images/quote.png" alt="SEP-38: a firm quote for 100 USDC to PHP with its expires_at, price, amounts and fee" /><p align="center"><b>Quotes that expire on the second</b></p></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/auth.png" alt="SEP-10: an expired challenge and a reused challenge are both rejected" /><p align="center"><b>Strict login, no grace period</b></p></td>
    <td width="50%"><img src="docs/images/calls.png" alt="The call log: every request the app made with its SEP, status and account" /><p align="center"><b>Every call your app made, kept</b></p></td>
  </tr>
</table>

### Run your app through it

```bash
npx useprova run --demo        # see it work: the demo app is refused twice, on purpose
npx useprova init my-app.ts    # a starter that finds the anchor, to fill in with your own code
npx useprova run my-app.ts     # a verdict for each of the 14 scenarios
npx useprova anchor            # only the mock anchor, with its playground, on http://localhost:8080
```

[Getting started](docs/START.md) takes you from here to a login that holds up, one step at a time.

On GitHub, `uses: armlynobinguar/prova@v0` does the same on every pull request and comments what was refused.
[Prova in CI](docs/CI.md).

### Try it in the browser

Open [useprova.dev/playground](https://useprova.dev/playground), or run `pnpm dev` and open
<http://localhost:8080/playground>. One button walks a whole SEP-31 transfer. Then open any of its requests,
change it, pick how the anchor should fail and send it yourself, by hand or from its terminal. Nothing touches a real network, and on the
site a private Prova anchor runs right in your tab. [What it can do](docs/GUIDE.md#playground).

<img src="docs/images/playground.png" alt="Prova's playground: the requests of a transfer on the left, one open for editing, and under it an answer that says REJECTED, checked against SEP-12" />

### See every run, down to the call

Open [useprova.dev/runs](https://useprova.dev/runs) for sample runs, or `npx useprova dashboard my-app.ts` for your own.

<img src="docs/images/dashboard-run.png" alt="Prova's dashboard: a refused scenario, everything that happened in order, and the 401 behind the refusal" />

[What it shows and where runs are kept](docs/DASHBOARD.md).

### Check your app in DevTools

<img src="docs/images/extension-panel.png" alt="Prova for DevTools: a transfer's calls, and a payment one stroop short with the check it failed" />

`pnpm build:extension`, then load `packages/extension/dist` in Chrome. [How to set it up](docs/EXTENSION.md).

## How Prova says no

| When you want to test…                  | …Prova                                                     |     |
| --------------------------------------- | ---------------------------------------------------------- | --- |
| a customer who needs more documents     | answers `NEEDS_INFO` and lists the missing fields          | ✅  |
| KYC that takes a while                  | keeps the customer `PROCESSING` for as long as you set     | ✅  |
| a sender or receiver who fails KYC      | answers `REJECTED`, per account or per customer type       | ✅  |
| a field the anchor won't accept         | rejects its first value and asks again                     | ✅  |
| a quote that runs out mid-transfer      | expires it at the exact millisecond of `expires_at`        | ✅  |
| a rate that moves                       | changes prices between two calls; firm quotes keep theirs  | ✅  |
| a login that's too slow or replayed     | refuses expired and reused SEP-10 challenges               | ✅  |
| a payment that's short, late or missing | matches Horizon payments by memo and amount                | ✅  |
| a callback that never comes             | sends signed callbacks and logs what your server answered  | ✅  |
| a refund or an outage                   | runs one of 14 scripted scenarios, step by step            | ✅  |
| a deposit or withdrawal that goes wrong | runs SEP-24 and SEP-6, with 14 more scenarios of their own | ✅  |

## What you can do

- **Point any app at it.** Prova speaks the same SEPs as a real anchor: it serves `stellar.toml`, logs
  you in with SEP-10, takes KYC over SEP-12, quotes over SEP-38 and transfers over SEP-31. Nothing in your
  app has to change. Deposits and withdrawals work too, over SEP-24 and SEP-6:
  [how](docs/SEP24-SEP6.md).
- **Decide every answer.** Rules for KYC, the market and the clock live in config or code, and you can
  change them between two calls without restarting.
- **Run it inside your tests.** The anchor is a plain Hono app, so a test can run it in-process with no
  ports, no network and a clock it controls.
- **Walk a transfer in the browser.** The playground runs every step of a SEP-31 transfer against your
  anchor with a throwaway test key. Edit and resend any request, make the anchor fail, see which SEP rule was
  broken, and copy it as curl, TypeScript or a Prova test.
- **Pay without a wallet.** Watch Horizon for real testnet payments, or tell Prova a payment arrived and
  watch the transaction go `pending_receiver`, then `completed`, with a signed callback at each step.
- **Find out which scenarios your app handles.** `npx useprova run my-app.ts` puts it through all 14 in under a
  second and calls each one struck or refused, with the requests, steps and callbacks that prove it, in the
  terminal, as JSON, JUnit or Markdown for [CI](docs/CI.md), or as one HTML page.
  [How the runner works](docs/RUNNER.md).
- **Fix and rerun from a dashboard.** `npx useprova dashboard my-app.ts` shows where your app stands, each run with its
  commit, and for every refusal the call that caused it. One button reruns only what was refused. Compare two runs,
  change the anchor's settings, write your own scenarios and check your callback receiver from the same page.
  [How the dashboard works](docs/DASHBOARD.md).
- **Check calls as you click.** [Prova for DevTools](docs/EXTENSION.md) is a Chrome extension that lists every
  SEP call your app makes and says what's wrong with it: a reused challenge, an expired quote, a payment with
  the wrong memo. It works with any anchor, and can send a tab to Prova with no change to your app.
- **See exactly what your app sent.** Every request is kept with its SEP, status, timing, body and
  account, ready for a check to judge.
- **Trust the run.** KYC and quotes are deterministic: the same inputs give the same answers, every time. Every
  report is signed, so no verdict can be changed unseen: `npx useprova verify prova.json`.
  [How signing works](docs/SIGNING.md).
- **Stay safe.** Prova only runs on test networks and refuses the public network at startup. It never
  holds real funds.

## Who it's for

- **Wallets and fintechs** sending cross-border payments through Stellar anchors (SEP-31)
- **Anchor integrators** who need the failure paths covered before going live
- **QA and CI pipelines** that want repeatable anchor behaviour instead of a shared, flaky sandbox

## Roadmap

- [x] Workspace, mock anchor, SEP-1 and SEP-10 (strict challenges, replay guard, every call recorded)
- [x] SEP-12 customers (`NEEDS_INFO`, `PROCESSING`, `ACCEPTED`, `REJECTED`) and SEP-38 quotes with `expires_at`
- [x] SEP-31 transactions, Horizon payment matching by memo and amount, signed callbacks
- [x] Scenario engine and the 14 core scenarios
- [x] Runner, checks and the `prova` CLI, with JSON and HTML reports, and a demo app refused twice on purpose
- [x] Web app: runs dashboard and run detail with the call inspector
- [x] Web app: scenarios, settings, callback checker, run comparison and a scenario editor
- [x] Browser extension: DevTools panel, popup and welcome page
- [x] `npx useprova`, a GitHub Action, and JUnit for other CI tools
- [x] Signed reports, and `useprova verify`
- [x] SEP-24 and SEP-6 deposits and withdrawals, with 14 transfer scenarios (`--transfers`)
- [x] Reverse mode: `prova probe` checks a real anchor's Testnet deployment against the SEPs ([guide](docs/REVERSE.md))
- [ ] Reports anchored on testnet, a verify page and share links
- [ ] Launch

Day by day in [ROADMAP.md](ROADMAP.md).

## For developers

```bash
pnpm install
cp .env.example .env
pnpm keys >> .env      # a fresh SEP-10 signing key and JWT secret
pnpm dev               # http://localhost:8080
```

Then log in and ask for a quote:

```bash
curl http://localhost:8080/.well-known/stellar.toml
curl -X POST http://localhost:8080/sep38/quote -H "Authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' \
  -d '{"context":"sep31","sell_asset":"stellar:USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5","buy_asset":"iso4217:PHP","sell_amount":"100","buy_delivery_method":"bank_account"}'
```

The [guide](docs/GUIDE.md) has the full walkthrough (a SEP-10 login in TypeScript, KYC, quotes and the
call log), how to run Prova inside your tests, every endpoint and every setting.

```
packages/anchor/     the mock anchor (Hono on Node): SEP-1, 10, 12, 31 and 38, scenarios, call recording
packages/playground/ the browser walkthrough
packages/runner/     the prova command and its checks
packages/extension/  Prova for DevTools, the Chrome extension
packages/useprova/   what npm gets: all of the above but the extension, in one package
action/              the GitHub Action, with action.yml
apps/web/            the dashboard
apps/docs/           the guides as pages, at useprova.dev/docs
site/                the landing page at useprova.dev
docs/                the guide and the README images
```

### Docker

```bash
docker build -t prova .
docker run --rm prova keys > prova.env
docker run -p 8080:8080 --env-file prova.env prova
```

## License

[MIT](LICENSE) · Built on [Stellar](https://stellar.org)

Prova is a testing tool for Stellar test networks. It never moves real money.
