# Prova in CI

Run your app through every scenario on each change, so a pull request that stops handling a refund says so before it
is merged. You need an app file first: see [Test your own app](RUNNER.md#test-your-own-app).

## GitHub

```yaml
name: Prova
on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read
  pull-requests: write # to comment the verdicts

jobs:
  prova:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: npm ci # whatever your app needs to run
      - uses: armlynobinguar/prova@v0
        with:
          app: prova.app.ts
```

On a pull request it leaves one comment with what was refused and why, and updates it on each push. The same goes in
the job's summary, and the reports are uploaded as `prova-report`. The job fails when a scenario is refused.

| Input               | Default        | What it does                                                                            |
| ------------------- | -------------- | --------------------------------------------------------------------------------------- |
| `app`               | required       | Your app file                                                                           |
| `working-directory` | `.`            | Where to run, for a monorepo                                                            |
| `only`              | all            | Only these scenarios, separated by commas                                               |
| `timeout`           | `15`           | Seconds of real time each scenario gets                                                 |
| `version`           | see below      | The `useprova` to run                                                                   |
| `fail-on-refused`   | `true`         | `false` reports refusals and lets the job pass, to start on an app that isn't there yet |
| `comment`           | `true`         | `false` keeps the verdicts off the pull request                                         |
| `artifact-name`     | `prova-report` | The name of the uploaded reports. Empty uploads none                                    |
| `report-secret`     | none           | A Stellar seed from a secret, to [sign the reports](SIGNING.md). Empty signs nothing    |
| `stamp`             | `false`        | `true` [stamps the signed report on testnet](STAMPS.md). Needs `report-secret`          |
| `stamp-secret`      | none           | A Stellar seed for the account that pays for stamps. Empty funds a new one each run     |

Outputs: `struck`, `refused`, `signer` (empty when unsigned), `stamp` (the transaction's link, empty when not stamped),
and `reports`, the folder with `prova.html`, `prova.json`, `prova.xml` and `prova.md`.

Without a `version` it runs the `useprova` in your `package.json`, or the latest if there is none. Installing it keeps
a new scenario from failing a pull request that has nothing to do with it.

Good to know:

- **Forks.** GitHub gives a pull request from a fork no permission to comment. The job still passes or fails, and the
  summary still has the verdicts. Don't switch to `pull_request_target` to get the comment: that would run the fork's
  code with your repository's permissions.
- **What sees your token.** Only the step that comments. The one that runs your app gets none.
- **Several apps.** Each app file has a comment of its own. Give each job its own `artifact-name`.
- **Signed reports.** Make a seed with `npx useprova keys`, keep it as a repository secret and pass it as
  `report-secret: ${{ secrets.PROVA_REPORT_SECRET }}`. Anyone can then check a report from the artifact with
  `npx useprova verify prova.json --signer <its account>`.

## Anywhere else

`--junit` writes the results in the format most CI tools read, with each scenario as a test.

GitLab:

```yaml
prova:
  image: node:24
  script:
    - npm ci
    - npx useprova run prova.app.ts --junit prova.xml --html prova.html
  artifacts:
    when: always
    paths: [prova.html]
    reports:
      junit: prova.xml
```

CircleCI (`store_test_results`), Jenkins (`junit 'prova.xml'`), Azure Pipelines (`PublishTestResults@2`) and others take
the same file. Keep the step that collects it running when the one before it fails.

Exit codes: `0` every scenario struck, `1` something refused, `2` Prova couldn't run the app.
