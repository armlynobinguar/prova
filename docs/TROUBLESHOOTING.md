# Troubleshooting

The messages people run into, what they mean and what to do. Back to the [README](../README.md).

## Starting Prova

### `npx prova` runs something else

npm has an unrelated package by that name. Use `npx useprova`, or install it with `npm install --save-dev useprova` and
`npx prova` is this one.

### It stops with a syntax error or an unknown option of Node's

Prova needs Node 22 or later. Check with `node --version`.

### `Port 8080 is taken: pass another with --port`

Something else listens there, often a Prova you started earlier. Stop it, or use `npx useprova anchor --port 8090`.
The dashboard takes `--port` too.

### `PROVA_NETWORK_PASSPHRASE is the public network`

Prova runs on test networks only, on purpose, and there is no way around it. Leave the setting out to use testnet.

## Running your app

### `… must export default an app with an async run(ctx)`

The file ran, but its default export isn't an app. End it with `export default app`, where `app` has a `name` and an
`async run(ctx)`. `npx useprova init` writes one to compare with.

### `fetch failed: … is outside the Prova run`

Your app called a server other than the mock anchor. During a run only the anchor answers, so nothing passes by luck.
Read the endpoints from `stellar.toml` at `ctx.baseUrl` in place of a fixed address, and stub your own backend.

### `The app threw: fetch failed`, and no calls above it

Your client uses the global `fetch`, which looks for `anchor.prova.test` on the network, where it doesn't exist. Hand it
`ctx.fetch`.

### `Still running at the time limit`

Each scenario gets 15 seconds of real time. An app that waits with `setTimeout` spends them waiting. Use `ctx.sleep`,
which moves the run's clock instead. If your app is only slow to start, pass `--timeout 60`.

### Quotes and tokens never expire, or expire at once

Your app compares `expires_at` with the computer's clock. The run has its own: use `ctx.now()`.

### `Stopped, but never told the user why`

Your app did the right thing, and Prova can't see your screen. Say what the user was told:
`ctx.note('told-user', 'Ben can’t receive money here')`.

### `Paid in a way the anchor could not match`

Pay exactly what the transaction asked for: `stellar_account_id`, `stellar_memo` with its `stellar_memo_type`, and the
amount to the last stroop. The evidence under the verdict has what you sent.

### The happy path is refused, though it works against another anchor

Another anchor may be more lenient. Open the refusal in [the dashboard](DASHBOARD.md) and look at the call it opens on.
[What each verdict checks](RUNNER.md#what-each-verdict-checks) has the rule.

## The dashboard

### `The dashboard only answers on localhost`

It runs your code, so it can't be reached from another machine or under another name. Open it at
`http://localhost:4310` on the computer it runs on. To show someone a run, send them the page from **Open report**.

### My run isn't there

The dashboard shows the runs kept in the folder it was started in. Start it where you ran the app, or pass the same
`--runs` to both. A run made with `--no-save` isn't kept.

### `Changed after signing`

The run's file isn't as Prova wrote it, so it no longer counts towards where your app stands. Run again.
[How signing works](SIGNING.md).

## The browser extension

### The panel stays empty

Allow your site on the welcome page, reload the app once, then open DevTools. The extension sees what the page itself
requests with `fetch` or `XMLHttpRequest`. Calls made by your server never pass through the browser: use
[the runner](RUNNER.md) for those.

## CI

### No comment on the pull request

The job needs `pull-requests: write`, and GitHub doesn't give that to a pull request from a fork. The job still passes or
fails, and its summary has the verdicts. [More on CI](CI.md#github).

## Still stuck?

[Open an issue](https://github.com/armlynobinguar/prova/issues) with the command, what it printed and your version
(`npx useprova --version`). A JSON report helps, made with `--json report.json`. It holds what your app sent, so check
there is no real customer data in it first.
