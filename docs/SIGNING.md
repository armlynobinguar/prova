# Signed reports: nobody can change a verdict unseen

Every run Prova keeps, and every JSON report it writes, is signed. Turn a refusal into a pass in the file, change the
commit it ran at or the settings it used, and the signature no longer matches.

```bash
npx useprova run my-app.ts --json prova.json
# … Signed as GBQ7…XK2P (.prova/keys/report.json)

npx useprova verify prova.json --signer GBQ7…XK2P
# ✓ Signed by GBQ7…XK2P at 2026-12-18T06:40:12.031Z, and unchanged since
```

`verify` exits 0 when the report is exactly what was signed, and 1 when it isn't, so a script can rely on it.

## Which key signs

- **`PROVA_REPORT_SECRET`**, when it is set: a Stellar secret seed (`S...`). Use it in CI, from a secret, so every
  report your pipeline makes has the same signer. `npx useprova keys` prints a fresh seed.
- **Otherwise a key Prova keeps for the folder**, in `.prova/keys/report.json`, made the first time. Prova writes a
  `.gitignore` next to it, so the secret never reaches git.

`--no-sign` leaves the JSON report and the kept run unsigned.

## What a signature covers

The report as the file holds it: every verdict, reason and cited line, and the evidence when it is there. For a kept
run, also its commit, where it ran from and the settings it used. The signature is the SHA-256 of that, written one
canonical way (keys sorted, no spaces), signed with Ed25519 as `prova-ed25519-v1`:

```json
"signature": {
  "scheme": "prova-ed25519-v1",
  "signer": "GBQ7…XK2P",
  "digest": "9f2c…",
  "signedAt": "2026-12-18T06:40:12.031Z",
  "value": "base64 Ed25519 signature over prova-report:v1:<digest>"
}
```

A signature proves the report is the one its signer made. It doesn't prove who the signer is: anyone can sign a
report they made up with a key of their own. So check against the account you expect, with `--signer`.

## Where it shows

- **The terminal** says which account signed.
- **The HTML report and the Markdown summary** end with the signer, the digest and the command to check them.
- **The dashboard** names the signer of each run. A run changed after signing is marked in coral, gets a warning on its
  page and no longer counts towards where your app stands.
- **The GitHub Action** signs with `report-secret` and has the signer as an output. Without a secret it signs nothing:
  a key made on a throwaway runner would prove nothing.

## A public timestamp

A signature says a report wasn't changed, not when it was made. [Stamp it on testnet](STAMPS.md) for that:
`npx useprova stamp prova.json`.

## From code

```ts
import { readFileSync } from 'node:fs';
import { verifySigned } from 'useprova';

const result = verifySigned(JSON.parse(readFileSync('prova.json', 'utf8')), { signer: 'GBQ7…XK2P' });
if (!result.ok) throw new Error(result.message); // unsigned, changed, forged, other-signer or malformed
```
