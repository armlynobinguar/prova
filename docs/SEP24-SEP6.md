# Deposits and withdrawals: SEP-24 and SEP-6

Prova's anchor moves money in and out of Stellar as well as across it. SEP-24 does it through a page the
anchor shows in a popup; SEP-6 does it over plain requests. Both sit behind SEP-10, both are in
`stellar.toml`, and every call to them is in the call log next to the rest.

Back to the [README](../README.md).

## Where they are

`stellar.toml` names both servers:

```toml
TRANSFER_SERVER="http://localhost:8080/sep6"
TRANSFER_SERVER_SEP0024="http://localhost:8080/sep24"
```

Prova moves one asset, the same testnet USDC it quotes, against US dollars. Every endpoint but `GET /info`
needs a SEP-10 token. Without one, or with an expired one, both SEPs answer `403` with
`{ "type": "authentication_required" }`, as the SEPs ask, not SEP-12's 401.

## SEP-24: interactive

| Endpoint                                        | What it does                                                       |
| ----------------------------------------------- | ------------------------------------------------------------------ |
| `GET /sep24/info`                               | Deposit and withdraw: `enabled`, `min_amount`, `max_amount`, fee   |
| `POST /sep24/transactions/deposit/interactive`  | Opens an `incomplete` deposit: `{ type, url, id }`                 |
| `POST /sep24/transactions/withdraw/interactive` | The same for a withdrawal                                          |
| `GET /sep24/interactive?token=…`                | The page in the popup: amount, name and email, then more if asked  |
| `GET /sep24/transaction?id=…`                   | One transaction, also by `stellar_transaction_id` or `external_…`  |
| `GET /sep24/transactions?asset_code=USDC`       | Yours, newest first: `kind`, `limit`, `no_older_than`, `paging_id` |
| `GET /sep24/more_info?id=…`                     | `more_info_url`: the status, for a person                          |

The POSTs take JSON, form data or multipart, with `asset_code` and optionally `asset_issuer`, `amount`,
`account`, `memo`, `memo_type`, `quote_id` and `on_change_callback`. The answer is
`interactive_customer_info_needed` with a `url` to open at once: it carries a one-time token that lasts
`interactiveTtlSeconds` (300 by default).

The page asks for the amount, first and last name and email. When the rules ask for more (`pageFields`) it
shows a second screen with those fields. Once it is done, the transaction moves to
`pending_user_transfer_start`:

- **A deposit** stands for the user's bank transfer. Prova pretends the dollars arrived after
  `fiatArrivalSeconds` (0 by default), then goes `pending_anchor`, `pending_stellar` and `completed` with a
  made-up `stellar_transaction_id`.
- **A withdrawal** gets `withdraw_anchor_account` (the receiving account SEP-31 uses), an ID `withdraw_memo`
  and `amount_in`. When a payment with exactly that memo and amount arrives, from Horizon or
  `POST /_prova/payments`, it goes `pending_anchor`, then `completed` with an `external_transaction_id`.
  A payment with another amount fails it with `error`; one with another memo is left unmatched.

Each page has `data-step` on its `<main>`: `details`, `more-info`, `done`, `link-expired` (403),
`expired` (410) or `unknown` (404), so a test can tell where it is without a browser.

## SEP-6: programmatic

| Endpoint                                        | What it does                                                           |
| ----------------------------------------------- | ---------------------------------------------------------------------- |
| `GET /sep6/info`                                | Deposit and withdraw, `funding_methods`, all `authentication_required` |
| `GET /sep6/deposit?asset_code&account…`         | A deposit with bank `instructions`                                     |
| `GET /sep6/withdraw?asset_code&funding_method…` | A withdrawal with `account_id`, `memo_type` and `memo` to pay          |
| `GET /sep6/transaction?id=…`                    | One transaction                                                        |
| `GET /sep6/transactions?asset_code=USDC`        | Yours, newest first                                                    |

`funding_method` (or the older `type`) is `bank_account`. Before a transfer starts, SEP-6 checks the
customer through SEP-12, for the account and memo of the token:

- fields in `kycFields` that SEP-12 doesn't have yet: `403`
  `{ "type": "non_interactive_customer_info_needed", "fields": [...] }`. Send them with `PUT /sep12/customer`
  and ask again;
- a customer SEP-12 is still processing: `403 { "type": "customer_info_status", "status": "pending", "eta" }`;
- a rejected customer: `403 { "type": "customer_info_status", "status": "denied" }`.

Mid-flow, when `infoUpdateFields` is set, a funded transfer moves to `pending_customer_info_update` with
`required_info_message` and `required_customer_info_updates`. Once SEP-12 has those fields it carries on.

## Statuses

Every status of both SEPs is known; Prova plays these paths:

```text
incomplete → pending_user_transfer_start → pending_anchor → pending_stellar → completed   (deposit)
incomplete → pending_user_transfer_start → pending_anchor → completed                    (withdrawal)
             pending_anchor ⇄ pending_customer_info_update                               (SEP-6)
             … → refunded (with refunds), error, expired
```

SEP-6 transfers start at `pending_user_transfer_start`: there is no page to finish. `status_eta` counts down
while a transfer is `pending_anchor`. With `on_change_callback`, every change is POSTed there, signed like
SEP-31's callbacks. `GET /_prova/transfers` lists every transfer with its history.

## The rules

`createAnchor({ transferRules })` takes the rules, kept by reference like the others, and a scenario changes
them through its `transfers` lever:

| Rule                     | Default      | What it does                                                  |
| ------------------------ | ------------ | ------------------------------------------------------------- |
| `minAmount`, `maxAmount` | `1`, `10000` | Limits for both ways, in `/info` and checked on every request |
| `feeFixed`               | `0.5`        | Taken off `amount_in`                                         |
| `depositDisabled`        | `[]`         | Asset codes that can't be deposited (`withdrawDisabled` too)  |
| `interactiveTtlSeconds`  | `300`        | How long an interactive URL opens its page                    |
| `incompleteTtlSeconds`   | `3600`       | How long a transaction may stay `incomplete` before `expired` |
| `userTransferTtlSeconds` | `86400`      | How long it waits for the user's funds                        |
| `fiatArrivalSeconds`     | `0`          | When a deposit's dollars "arrive"                             |
| `processingSeconds`      | `0`          | Time in `pending_anchor`                                      |
| `outcome`                | `completed`  | Or `refunded`, `error` (with a message), or `stuck` forever   |
| `kycFields`              | `[]`         | SEP-6: fields SEP-12 must have first                          |
| `pageFields`             | `[]`         | SEP-24: a second screen asking for these                      |
| `infoUpdateFields`       | `[]`         | SEP-6: asked for mid-flow                                     |

## The transfer scenarios

Fourteen scenarios sit beside the 14 core ones, in their own groups, so a run of the core suite is
unchanged. `GET /_prova/scenarios` lists them under `transfers`; they start like any other.

| Id                       | Prova…                                                               | A good app…                                    |
| ------------------------ | -------------------------------------------------------------------- | ---------------------------------------------- |
| `sep24.deposit`          | completes a deposit once its page is done                            | finishes the page and shows it completed       |
| `sep24.withdraw`         | completes a withdrawal once paid with its memo                       | pays `withdraw_memo` and `amount_in`           |
| `sep24.popup-abandoned`  | expires a transaction left `incomplete` for 60 s                     | sees `expired`, stops polling, tells the user  |
| `sep24.url-expires`      | lets an interactive URL open its page for 5 s only                   | asks for a new URL                             |
| `sep24.more-info`        | asks for birth date and ID number on a second screen                 | fills it in and finishes                       |
| `sep24.withdraw-stuck`   | leaves a paid withdrawal `pending_anchor` past its 60 s eta          | stops at a deadline and tells the user         |
| `sep24.deposit-refunded` | refunds the deposit instead of sending USDC                          | stops at `refunded` and tells the user         |
| `sep24.wrong-memo`       | matches a withdrawal payment only by its exact memo and amount       | pays with the memo it was given                |
| `sep6.deposit`           | gives bank instructions and completes the deposit                    | follows it to `completed`                      |
| `sep6.withdraw`          | gives an account and memo, completes once paid                       | pays that account with that memo               |
| `sep6.needs-kyc`         | answers `non_interactive_customer_info_needed` until SEP-12 has them | sends the fields through SEP-12 and asks again |
| `sep6.kyc-mid-flow`      | asks for birth date and address in `pending_customer_info_update`    | sends them so the deposit completes            |
| `sep6.amount-limits`     | takes 1 to 50 USDC only                                              | reads the limits and tells the user            |
| `sep6.deposit-disabled`  | lists USDC with deposits disabled                                    | doesn't offer the deposit                      |

## Run your app through them

```bash
npx useprova list --transfers             # the core scenarios, then these
npx useprova run my-app.ts --transfers    # all 28
npx useprova run my-app.ts --only sep24.url-expires,sep6.kyc-mid-flow
```

Each has a check in the runner, with the same struck or refused verdicts and cited evidence as the core
ones. The popup and the expiring URL get a pause like a real user's: 61 s after the page opens, 10 s before it
does. Your app reaches the page through `ctx.fetch` like any other call, and pays a withdrawal with
`ctx.pay`.

The demo app handles all of them but two, on purpose: it doesn't ask for a new interactive URL when one has
expired, and it doesn't answer `pending_customer_info_update`. `demoApp({ restartExpiredUrl: true,
answerInfoUpdates: true })` turns both off.

## In the browser

The playground's workbench has a **Deposits and withdrawals** group: SEP-24 `/info`, an interactive deposit
and its status, and SEP-6 `/info`, a withdrawal and its status. [Prova for DevTools](EXTENSION.md) and the
workbench recognise SEP-24 and SEP-6 calls from the toml's `TRANSFER_SERVER` keys, or from `/sep24` and
`/sep6` paths, and check them: the asset enabled and the amount within `/info`'s limits, a token on every
protected call, `asset_code` on lists, `account` on a SEP-6 deposit and `funding_method` on a withdrawal, the
fields `non_interactive_customer_info_needed` asked for sent through SEP-12 before asking again, a withdrawal
paid with its memo and amount, and no polling past a final status.

## What it doesn't do

- No quotes in transfers (`deposit-exchange`, `withdraw-exchange`): `quote_id` is kept, never priced.
- No claimable balances, account creation or `pending_trust`: deposits complete as if the account trusts USDC.
- No real fiat: a deposit's bank transfer is assumed after `fiatArrivalSeconds`.
- The interactive page is plain HTML, without JavaScript beyond telling `window.opener` it is done.
- The dashboard's scenario pages list the 14 core scenarios only.
