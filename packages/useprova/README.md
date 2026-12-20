# Prova

Test your Stellar SEP-31 app against a mock anchor that says no on demand: expired quotes, rejected customers,
refunds and outages. Prova runs your app through 14 scenarios and tells you which ones it handles, with the calls
that prove it.

```bash
npx useprova run --demo             # see it work: the demo app is refused twice, on purpose
npx useprova init my-app.ts         # a starter file to fill in with your own code
npx useprova run my-app.ts          # a verdict for each scenario; exits 1 when any is refused
npx useprova dashboard my-app.ts    # every run, down to the call, at http://localhost:4310
npx useprova anchor                 # the mock anchor and its playground, at http://localhost:8080
```

Needs Node 22 or later. A run takes about a second, uses no network and moves no money.

Install it in your project to pin the version, to get types for your app file, and to use the shorter name:

```bash
npm install --save-dev useprova
npx prova run my-app.ts
```

Without it installed, `npx prova` fetches an unrelated package of that name: use `npx useprova`.

## Your app, as Prova runs it

```ts
import type { AppUnderTest } from 'useprova';
import { sendTransfer } from './src/transfer';

const app: AppUnderTest = {
  name: 'My remittance app',
  async run(ctx) {
    await sendTransfer({ anchorUrl: ctx.baseUrl, fetch: ctx.fetch, signer: ctx.keypair, pay: ctx.pay });
  },
};

export default app;
```

## In CI

On GitHub, the action comments the verdicts on the pull request and fails it when a scenario is refused:

```yaml
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  prova:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: npm ci
      - uses: armlynobinguar/prova@v0
        with:
          app: my-app.ts
```

Anywhere else, `--junit results.xml` gives your CI tool test results it can show.

[Getting started](https://useprova.dev/docs/start) · [The runner](https://useprova.dev/docs/runner) ·
[CI](https://useprova.dev/docs/ci) · [Troubleshooting](https://useprova.dev/docs/troubleshooting) · MIT
