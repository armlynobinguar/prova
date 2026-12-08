# Prova

**Every way an anchor can say no. On demand.**

Prova is an open-source mock Stellar anchor for teams integrating cross-border payments (SEP-31). Point
your app at it, script the failures a real anchor only shows you in production, and get a report of how
your integration held up.

> Status: day 1 of 10. The mock anchor serves SEP-1 and SEP-10 and records every call. See
> [ROADMAP.md](ROADMAP.md).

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

## How Prova differs from a real anchor

- **Test networks only.** The public network passphrase is refused at startup.
- **Strict by design.** Challenges expire exactly at their `maxTime` (the Stellar SDK allows five minutes
  of grace), and each signed challenge can be exchanged once.
- **Everything is recorded.** Each call keeps its SEP, status, timing, body and authenticated account,
  so later checks can judge what your app did.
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
  src/calls/       call recording
  src/auth/        requireAuth for SEP-10 protected routes
```

## License

MIT
