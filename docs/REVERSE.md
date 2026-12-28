# Reverse mode: probe a real anchor against the SEPs

Everywhere else, Prova is the anchor and your app is under test. Reverse mode turns that around: `prova probe`
points Prova at a real anchor's **Testnet** deployment and checks it against SEP-1, SEP-10, SEP-12, SEP-38 and
SEP-31, the way a careful sending app would. Each probe is **struck**, **refused** or **unchecked**, with the
requests behind it: what was sent, what came back, and how long it took.

Back to the [README](../README.md).

```bash
npx useprova probe testanchor.stellar.org
npx useprova probe https://anchor.example.com --html probe.html --json probe.json
npx useprova probe localhost:8000                # an anchor on your machine, over plain http
```

`prova reverse` is another name for the same command. It exits 0 when nothing is refused, 1 when something is, and
2 on a usage error or when it stops early (no stellar.toml, or one for another network).

## What it never does

- **It never touches the public network.** The first probes read `NETWORK_PASSPHRASE` from the stellar.toml, and
  anything but the Testnet passphrase (`Test SDF Network ; September 2015`) stops the run before another request
  is sent. A SEP-10 challenge for another network is never signed.
- **It only talks https**, except to `localhost`, `127.0.0.1` and `[::1]`. A toml whose servers are plain http
  elsewhere is a refusal, and Prova sends them nothing: they would carry tokens and customer data.
- **It logs in as a throwaway account**, a fresh Testnet keypair made for the run. Its secret is never written
  anywhere. With `--fund`, and only then, Prova asks Friendbot to fund it first, for anchors that refuse
  unfunded accounts.
- **It makes up its customers.** SEP-12 fields get obviously fake values (`Ada Probe`, `probe@example.com`), and
  no files are uploaded. It never pays a transaction.

## What it checks

### SEP-1

| Code | Probe                                            | A compliant anchor                                                |
| ---- | ------------------------------------------------ | ----------------------------------------------------------------- |
| ---  | ---                                              | ---                                                               |
| T1   | Serves a stellar.toml (`sep1.toml`)              | answers 200 with a stellar.toml Prova can read                    |
| T2   | Is on Testnet (`sep1.testnet`)                   | names the Testnet passphrase, "Test SDF Network ; September 2015" |
| T3   | Names what a SEP-31 sender needs (`sep1.fields`) | names a valid SIGNING_KEY and each server, over https             |
| T4   | Lets web wallets read it (`sep1.cors`)           | answers with Access-Control-Allow-Origin: *, as SEP-1 requires    |

### SEP-10

| Code | Probe                                                          | A compliant anchor                                                                                                    |
| ---- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| ---  | ---                                                            | ---                                                                                                                   |
| A1   | Hands out a well-formed challenge (`sep10.challenge`)          | answers a transaction with sequence 0 and only manageData operations, the first from the account with a 64-byte nonce |
| A2   | Signs challenges with its SIGNING_KEY (`sep10.signing-key`)    | builds the challenge from SIGNING_KEY’s account and signs it with that key, for Testnet                               |
| A3   | Names its home domain (`sep10.home-domain`)                    | names it "<home domain> auth", for the domain the stellar.toml is on                                                  |
| A4   | Names its web_auth_domain (`sep10.web-auth-domain`)            | has a web_auth_domain operation whose value is the host of WEB_AUTH_ENDPOINT                                          |
| A5   | Gives challenges time bounds (`sep10.time-bounds`)             | sets minTime and a maxTime a few minutes ahead, so a captured challenge soon stops working                            |
| A6   | Swaps a signed challenge for a token (`sep10.token`)           | answers 200 with a JWT for the account that hasn’t expired                                                            |
| A7   | Refuses a replayed challenge (`sep10.replay`)                  | refuses it (4xx): each challenge gets one token                                                                       |
| A8   | Refuses a challenge it didn’t sign (`sep10.wrong-key`)         | refuses it (4xx): only challenges SIGNING_KEY signed count                                                            |
| A9   | Refuses a challenge the account didn’t sign (`sep10.unsigned`) | refuses it (4xx): the account’s signature is the proof                                                                |
| A10  | Refuses an expired challenge (`sep10.expired`)                 | refuses it (4xx)                                                                                                      |
| A11  | Takes its own token (`sep10.token-works`)                      | lets the request through: no 401 or 403                                                                               |
| A12  | Refuses an altered token (`sep10.altered-token`)               | refuses both with 401 or 403                                                                                          |

### SEP-12

| Code | Probe                                                | A compliant anchor                                                   |
| ---- | ---------------------------------------------------- | -------------------------------------------------------------------- |
| ---  | ---                                                  | ---                                                                  |
| K1   | Says what a new customer must give (`sep12.fields`)  | answers 200 with status NEEDS_INFO and the fields it needs           |
| K2   | Says what is still missing (`sep12.missing`)         | keeps it NEEDS_INFO and lists the required fields not yet given      |
| K3   | Registers a sender (`sep12.sender`)                  | answers with an id, and GET /customer gives one of SEP-12’s statuses |
| K4   | Registers a receiver (`sep12.receiver`)              | answers with an id, and GET /customer gives one of SEP-12’s statuses |
| K5   | Refuses customers without a token (`sep12.no-token`) | refuses it with 401 or 403                                           |

### SEP-38

| Code | Probe                                                   | A compliant anchor                                                                                              |
| ---- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| ---  | ---                                                     | ---                                                                                                             |
| Q1   | Lists what it trades (`sep38.info`)                     | answers 200 with assets in Asset Identification Format (stellar:CODE:ISSUER, iso4217:XXX)                       |
| Q2   | Prices what it sells for (`sep38.prices`)               | answers 200 with buy_assets, each a price as a decimal string                                                   |
| Q3   | Gives an indicative price (`sep38.price`)               | answers 200 with price, sell_amount, buy_amount and fee                                                         |
| Q4   | Refuses a firm quote without a token (`sep38.no-token`) | refuses it with 401 or 403                                                                                      |
| Q5   | Gives a firm quote with expires_at (`sep38.quote`)      | answers with an id, an expires_at in the future, the price and amounts, and GET /quote/:id gives the same quote |
| ---  | ---                                                     | ---                                                                                                             |
| Q6   | Honours a quote before it expires (`sep38.honoured`)    | opens the transaction (201) at the quoted price                                                                 |
| Q7   | Refuses a quote after it expires (`sep38.expired`)      | refuses the transaction (4xx): an expired price is no price                                                     |

### SEP-31

| Code | Probe                                                       | A compliant anchor                                                                                |
| ---- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| ---  | ---                                                         | ---                                                                                               |
| D1   | Says what it receives (`sep31.info`)                        | answers 200 with a receive object: each asset, its limits, and the SEP-12 customer types it needs |
| ---  | ---                                                         | ---                                                                                               |
| D2   | Refuses a transaction without a token (`sep31.no-token`)    | refuses it with 401 or 403                                                                        |
| D3   | Refuses a transaction with no amount (`sep31.no-amount`)    | refuses it with 400 and an error naming what’s missing                                            |
| D4   | Refuses an asset it doesn’t receive (`sep31.unknown-asset`) | refuses it with 400 and an error                                                                  |
| D5   | Refuses an amount over its limit (`sep31.over-limit`)       | refuses it with 400 and an error                                                                  |
| D6   | Asks for customers it doesn’t know (`sep31.customer-info`)  | refuses it with 400 customer_info_needed and the SEP-12 type to register                          |
| D7   | Opens a transaction for known customers (`sep31.open`)      | answers 201 with an id and where to pay, and GET /transactions/:id shows it                       |

### Callbacks

| Code | Probe                                                     | A compliant anchor                                                        |
| ---- | --------------------------------------------------------- | ------------------------------------------------------------------------- |
| ---  | ---                                                       | ---                                                                       |
| C1   | Takes a callback URL (`callbacks.accepted`)               | answers 2xx, and POSTs the transaction to the URL when its status changes |
| C2   | Signs callbacks with its SIGNING_KEY (`callbacks.signed`) | signs every callback with the key in its stellar.toml                     |
| C3   | Sends fresh callbacks (`callbacks.fresh`)                 | signs it within 120 s of sending, so a receiver can refuse replays        |

## Waiting, and what stays unchecked

Two probes need time to pass: an expired challenge (A10) and an expired quote (Q7). Prova waits for real, but only
up to `--wait` seconds (default 30). A challenge that lasts 15 minutes is left **unchecked**, with the exact
`--wait` that would check it:

```bash
npx useprova probe anchor.example.com --only sep10.expired --wait 905
```

Other probes are unchecked when what they need isn't there: no `ANCHOR_QUOTE_SERVER` in the toml, customers
SEP-12 is still reviewing, a customer type that needs a file upload, or an anchor that doesn't take SEP-31
callbacks. Every unchecked probe says why, in every report.

`--only` takes probe ids or their group (`--only sep10,sep38.expired`). The probes the chosen ones need, like
getting a token or registering customers, run too.

## Callbacks

To check that callbacks are signed with the anchor's `SIGNING_KEY` and fresh, Prova starts a receiver on this
machine and gives the transaction it opened a callback URL. An anchor on your machine reaches it directly. A
Testnet anchor can't reach `localhost`, so give it a public tunnel to the receiver:

```bash
cloudflared tunnel --url http://localhost:4400      # or ngrok http 4400
npx useprova probe anchor.example.com --callback-port 4400 --callback-url https://<your-tunnel>/callback
```

Prova checks the `Signature` header (or the older `X-Stellar-Signature`) over
`<timestamp>.<host>.<body>`, where the host is the callback URL's, and refuses a callback that is unsigned,
signed by another key, or more than 120 s old. SEP-31 anchors call back when a status changes; if none comes within
`--callback-wait` seconds (default 10), the callback probes are unchecked.

## Reports

The same as [`prova run`](RUNNER.md#reports-and-ci): `--html`, `--json`, `--junit` (unchecked probes are
skipped tests) and `--markdown`, each written for a probe rather than an app. The JSON report and the kept run are
signed like any other ([signed reports](SIGNING.md)), so `prova verify probe.json` works on them.

Each probe is kept in `.prova/runs` (or `--runs`, or not at all with `--no-save`), so
`prova dashboard` shows it beside your app's runs: the run page names the anchor, shows each probe's requests in
the inspector, and lists what went unchecked.

## Options

| Option                                                         | Default       | What it does                                         |
| -------------------------------------------------------------- | ------------- | ---------------------------------------------------- |
| `--only <id,id>`                                               | every probe   | Only these probes or groups, and what they need      |
| `--wait <seconds>`                                             | 30            | Longest real wait for a challenge or quote to expire |
| `--fund`                                                       | off           | Fund the throwaway account with Friendbot first      |
| `--callback-url <url>`                                         | none          | A public https tunnel to the callback receiver       |
| `--callback-port <n>`                                          | any free port | Where the callback receiver listens                  |
| `--callback-wait <seconds>`                                    | 10            | How long to wait for a callback                      |
| `--timeout <seconds>`                                          | 15            | Real time each request gets                          |
| `--html`, `--json`, `--junit`, `--markdown`                    | none          | Write the report                                     |
| `--no-evidence`, `--runs`, `--no-save`, `--no-sign`, `--quiet` |               | As for `prova run`                                   |

## How it is tested

The probes run in CI against Prova's own mock anchor, started in the same process with a clock the probes move,
so waiting out a 15-minute challenge takes no time and nothing touches the network. The same tests break the mock
on purpose (a clock that never moves, so expired challenges and quotes are honoured; altered tokens let through;
callbacks unsigned or signed by another key; validation that opens transactions) and check that each is refused.
