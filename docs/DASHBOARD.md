# The dashboard: your runs, and the calls behind each verdict

Every `prova run` is kept, and the dashboard shows them: where your app stands now, each run, and for each
scenario everything that happened, in order. [See it with sample runs](https://useprova.dev/runs).

```bash
npx useprova dashboard my-app.ts     # on http://localhost:4310
npx useprova dashboard --demo        # with Prova's demo app
npx useprova dashboard               # only to look: it shows runs but can't start one
```

In a checkout of this repository, `pnpm dashboard my-app.ts` builds the page first, and `pnpm prova dashboard` starts it
without building again.

## What it shows

<img src="images/dashboard.png" alt="The dashboard: 12 of 14 struck, a mark per SEP, the list of runs and what is refused now" />

- **Where your app stands.** The headline and the marks use each scenario's newest verdict, so rerunning only
  the refused ones updates those and keeps the rest.
- **Runs**, newest first, from your terminal, from CI or from the dashboard, with the commit. A `+` after the
  commit means files had changes that weren't committed. A run made in a terminal shows up by itself.
- **Refused now**, with the reason for each.

<img src="images/dashboard-run.png" alt="A run: the scenarios, the timeline of one, and the inspector on the 401 that got it refused" />

Open a run for its scenarios. Each has a timeline of your app's calls, its payments, the callbacks Prova sent,
what Prova did on purpose and what your app said with `ctx.note`. Rows with a coloured edge are the evidence
for the verdict, and a refusal opens on the call that went wrong. Pick any row to see what was sent and what
came back. The same poll made many times in a row is one row, `×38`.

**Rerun refused** runs your app again on only those scenarios. It reads your app file each time, so fix, save
and press it.

## Compare two runs

A run offers **Compare with run N**, the newest earlier run of the same app with a scenario in common. The
comparison heads with what changed, like "1 fixed, nothing broke", lists the settings that differ, and puts
each scenario's verdict, reason and number of calls side by side, linking into either run. Pick any two runs
at the top.

## Scenarios

Every scenario a run uses, grouped by SEP: what the anchor does, what a good app does, each step in words
(when it fires and what it changes), and your app's newest verdict on it. **Run** puts your app through just
that one and opens the run. **Copy** opens a core scenario in the editor; **Edit** opens one of yours.

## Write your own

The **Editor** takes a scenario as JSON, the same shape the core ones have, and checks it as you type: where
the JSON broke, or each field that doesn't hold and why. Buttons add common steps: tokens that expire, slow
KYC, quotes that expire, an outage, callbacks sent twice, a payout that fails. Name a core scenario in
`checkAs` to be judged by its check; without it, your app is struck when it finishes without an error.

**Save** keeps it in `.prova/scenarios/<id>.json`, and every run includes it from then on, from the
dashboard, a terminal or CI. **Save and run** also runs it and opens the run.

## Change the anchor

**Settings** holds what every run's anchor starts from: token, challenge and quote lifetimes, KYC review time
and outcome, the fee, currencies, SEP-31 limits and payout time. Scenarios change the anchor on top of them.
Save checks them the way the anchor reads them. They are kept in `.prova/settings.json`, only those that
differ from the default, and each run keeps the ones it used.

## Check your callback receiver

**Callbacks** sends five SEP-31 status callbacks to a URL, your receiver on this machine or anywhere:

| Callback                   | A careful receiver |
| -------------------------- | ------------------ |
| Signed by the anchor's key | takes it (2xx)     |
| The same one again         | takes it (2xx)     |
| Signed by another key      | refuses it (4xx)   |
| Signed ten minutes ago     | refuses it (4xx)   |
| Changed after signing      | refuses it (4xx)   |

Each comes back struck or refused, with what was sent and what came back. The page shows the key to trust:
a new one each time the dashboard starts, or your local anchor's when `PROVA_SIGNING_SECRET` is set.

The sample at useprova.dev shows the scenarios, the default settings and comparisons. Writing scenarios,
saving settings and checking a receiver need the dashboard on your machine.

## Where runs are kept

In `.prova/runs`, one JSON file per run, under the folder you run the command in.

| Option         | What it does                                                            |
| -------------- | ----------------------------------------------------------------------- |
| `--runs <dir>` | Keep runs in, or show them from, another folder (`run` and `dashboard`) |
| `--no-save`    | Don't keep this run (`run`)                                             |
| `--port <n>`   | Serve on another port than 4310 (`dashboard`)                           |

- A run holds what your app sent and got, up to 8 KB a body, without SEP-10 tokens. Prova writes a
  `.gitignore` into a runs folder it makes, so they stay out of your repository.
- Nothing deletes old runs. To remove one, delete its file.
- To see a CI run, keep the folder as an artifact and copy its files into yours:

```yaml
- run: npx useprova run my-app.ts
- if: always()
  uses: actions/upload-artifact@v4
  with:
    name: prova-runs
    path: .prova/runs/*.json
    include-hidden-files: true
```

## Only on your machine

The dashboard runs your code, so it listens on `127.0.0.1` only, and refuses requests that come from another
website's pages or under another name than localhost. There is no login and no way to open it to a network.
