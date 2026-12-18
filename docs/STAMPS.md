# Testnet stamps: a public timestamp for a signed report

A signature proves a report wasn't changed. A stamp proves **when** it existed: Prova puts the report's SHA-256 on the
Stellar testnet, as the memo of a transaction anyone can look up. Nobody, you included, can say later that a report was
made earlier than its stamp's ledger.

```bash
npx useprova run my-app.ts --json prova.json --stamp
# … Stamped on testnet in ledger 6311028: https://stellar.expert/explorer/testnet/tx/653d…

npx useprova verify prova.json
# ✓ Signed by GBQ7…XK2P at 2026-12-18T07:08:52.031Z, and unchanged since
# ✓ Stamped on testnet at 2026-12-18T07:08:55Z, ledger 6311028, by GAOI…HVDW
```

Stamp a report you already have with `npx useprova stamp prova.json`, or a run from its page in the dashboard.

## What goes on testnet

One transaction from the stamp account: a `bumpSequence` to 0, which changes nothing, with the report's digest as its
32-byte **hash memo**. It costs the base fee in test lumens and moves no funds. The digest is the one the signature
covers, so a report must be signed to be stamped.

The stamp is written into the report next to its signature, outside what the signature covers:

```json
"stamp": {
  "scheme": "prova-stamp-v1",
  "network": "testnet",
  "digest": "9f2c…",
  "txHash": "653d…",
  "ledger": 6311028,
  "account": "GAOI…HVDW",
  "stampedAt": "2026-12-18T07:08:56.044Z",
  "explorer": "https://stellar.expert/explorer/testnet/tx/653d…"
}
```

## Checking a stamp

`prova verify` asks testnet for the transaction and checks that it exists, succeeded and carries exactly the report's
digest. The ledger, the time and the account it prints come from testnet, never from the file, so a stamp pointing at
someone else's transaction, or made for another version of the report, is refused. `--offline` checks the signature
alone.

## The stamp account

- **`PROVA_STAMP_SECRET`**, when it is set: a Stellar seed for a testnet account of yours.
- **Otherwise one Prova keeps** in `.prova/keys/stamp.json`, next to the report key and out of git. The first stamp
  asks Friendbot to fund it.

It is a different key from the one that signs reports, so the report key never goes near a network.

## Good to know

- **Testnet only.** Prova never stamps on the public network. Testnet is reset now and then, and a reset takes old
  stamps with it, so a stamp is a timestamp for weeks and months, not years.
- **No network, no stamp.** `prova run --stamp` keeps the verdicts when testnet can't be reached, says so, and
  `prova stamp` can try again later.
- **In CI**, the action takes `stamp: true` with `report-secret`, and `stamp-secret` for a lasting stamp account.
  Its `stamp` output is the transaction's link.
- `PROVA_STAMP_HORIZON_URL` and `PROVA_STAMP_FRIENDBOT_URL` point stamps at another Horizon, e.g. a local testnet.
