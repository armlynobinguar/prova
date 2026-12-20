# Prova for DevTools

A Chrome extension that shows every SEP call your app makes in the browser and checks each one against the
spec as you click. Back to the [README](../README.md).

![The Prova panel: a transfer's calls on the left, and on the right a payment one stroop short with the check it failed](images/extension-panel.png)

It works with any anchor, not just Prova. With a Prova anchor you can also run scenarios from the panel, and
send a tab to Prova without changing your app.

## Install it

It isn't in the Chrome Web Store yet, so build it and load it yourself (Chrome 120 or newer):

```bash
pnpm install
pnpm build:extension     # → packages/extension/dist
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick `packages/extension/dist`.
3. On the welcome page, allow the site your app runs on (**Allow localhost** covers every port).
4. Reload your app once, open DevTools (F12) and pick the **Prova** tab.

## What you see

- **The panel** lists the calls in order: lime when right, coral when something should change. Pick one for its
  checks, what was sent, what came back and a curl to repeat it. Repeated polls fold into one line.
- **The popup** sums up the tab: how many calls, how many problems, and a mark per SEP.
- **The badge** on the icon counts the tab's problems as they happen.

<img src="images/extension-popup.png" alt="The popup: 11 SEP calls, 1 problem, with the SEP-31 mark in coral" width="300" />

Besides ✓ and ✕, a check can be a note (•): something worth knowing that isn't your app's fault, such as a
customer the anchor rejected.

## What it checks

| Calls            | ✕ when your app…                                                                                    |
| ---------------- | --------------------------------------------------------------------------------------------------- |
| Any SEP endpoint | calls another address than the one in `stellar.toml`                                                |
| Protected ones   | sends no token, or one the anchor already refused                                                   |
| After a failure  | retries within 0.5 s of a 5xx, a 429 or no answer                                                   |
| SEP-10           | signs a challenge the `SIGNING_KEY` didn't sign for this network, signs late, or sends one twice    |
| SEP-12           | leaves out fields `NEEDS_INFO` asked for, or polls more than once a second                          |
| SEP-38           | leaves out `context`, misnames an asset, or fixes both amounts or neither                           |
| SEP-31 open      | uses an expired or spent quote, another amount than the quote's, or a customer who isn't `ACCEPTED` |
| The payment      | pays another amount, memo or account than the transaction gave                                      |
| SEP-31 status    | polls more than once a second, or keeps polling after a final status                                |

The payment is read from the transaction your app submits to Horizon, or from `POST /_prova/payments`.

It sees what the page itself requests with `fetch` or `XMLHttpRequest`. Calls your server makes don't pass
through the browser: for those, use [the runner](RUNNER.md) or `GET /_prova/calls`. Calls made from web
workers aren't seen either.

## Send a tab to Prova

Turn on **Send this tab to your Prova anchor** in the popup and reload. Every `stellar.toml` the tab asks for
now comes from your Prova anchor. As an app reads its endpoints from there, the whole flow follows, and you
can run scenarios against an unchanged build.

Two things to know:

- Wallets check that a challenge names the anchor's domain. Start Prova with the domain it stands in for:
  `PROVA_HOME_DOMAIN=testanchor.stellar.org npx useprova anchor`.
- An app with its endpoints written in, instead of read from `stellar.toml`, keeps calling the old ones.

## Privacy

- It starts with access to no site. It runs only on the ones you allow, and the welcome page removes them again.
- It looks only at SEP calls. Everything else a page requests passes through untouched.
- Calls stay in the browser's memory until you clear them, close the tab or quit. The only address it
  contacts is the anchor you connect.
- Token signatures and Stellar secret keys are removed before a call is kept. The rest is shown as sent,
  customer details included, so test with made-up people.

## Working on it

```
packages/checks/   the spec checks, and what a tab has learned so far
packages/extension/
  src/page/        runs in the page: wraps fetch and XMLHttpRequest
  src/content/     passes calls from the page to the extension
  src/log/         calls into the lines the panel and popup show
  src/background/  the service worker: tabs, allowed sites, the anchor's scenarios, the badge
  src/ui/          panel, popup and welcome page
  public/          their HTML, styles and icons
  e2e/             Playwright tests with the extension loaded in Chromium
```

```bash
pnpm build:playground && pnpm e2e:extension   # needs: npx playwright install chromium
```

The tests load a second build, `dist-e2e`, that is already allowed on localhost, because a test can't answer
Chrome's permission prompt. The build you install asks first.
