# Roadmap: 10 days

Each day is one branch and one pull request.

- [x] **Day 1 · Foundation, SEP-1, SEP-10.** Workspace, strict TypeScript, lint, tests, CI. Mock anchor
      with config, call recording, stellar.toml, challenge and token, `requireAuth`.
- [x] **Day 2 · SEP-12 and SEP-38.** Customers with ACCEPTED / NEEDS_INFO / PROCESSING / REJECTED. Quotes
      with `expires_at`.
- [x] **Day 3 · SEP-31 and payments.** Transactions, Horizon payment matching by memo and amount, status
      flow, signed callbacks.
- [x] **Day 4 · Scenario engine.** Step-based scenarios and the 14 core scenarios.
- [x] **Day 5 · Runner, checks, CLI.** Struck / refused verdicts with evidence, `npx prova run`, JSON and
      HTML reports, a demo app that refuses two scenarios.
- [x] **Day 6 · Web app I.** Runs dashboard and run detail with the call inspector. `prova dashboard`, with
      every run kept on disk, and sample runs at useprova.dev/runs.
- [x] **Day 7 · Web app II.** Scenarios, mock anchor settings, callback checker, run comparison, editor.
      Settings and your scenarios live in `.prova/`, so runs from a terminal and from CI use them too.
- [x] **Day 8 · Browser extension.** DevTools panel, popup, welcome page. Built ahead of days 6 and 7, as it
      needs neither.
- [ ] **Day 9 · Trust and CI.** Signed reports anchored on testnet, verify page, share links. Done ahead: the
      GitHub Action, JUnit and Markdown reports, and `useprova` ready for npm. Done: signed reports and
      `prova verify`.
- [ ] **Day 10 · Launch.** Landing, docs, onboarding, states, deploy, demo.

Done after the ten days: SEP-24 and SEP-6 deposits and withdrawals, with 14 transfer scenarios of their own.
See [docs/SEP24-SEP6.md](docs/SEP24-SEP6.md).

Done after the ten days: **reverse mode.** `prova probe <home-domain>` points Prova at a real anchor's Testnet
deployment and checks SEP-1, SEP-10, SEP-12, SEP-38, SEP-31 and its callbacks, with signed reports the dashboard
shows. See [docs/REVERSE.md](docs/REVERSE.md).

Later: chaos mode, record and replay, hosted plans.
