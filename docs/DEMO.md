# Showing Prova to someone

A walk through Prova meant to fit in three minutes, for a call, a talk or a video. Everything in it is real: no slides
and no prepared answers, as the same inputs always give the same verdicts. Back to the [README](../README.md).

## Before you start

Make an app you can fix in front of people, in an empty folder:

```bash
npm init -y && npm install useprova
echo "import { demoApp } from 'useprova'; export default demoApp();" > demo.ts
npx useprova dashboard demo.ts
```

Leave it running, with <http://localhost:4310> in one browser tab and <https://useprova.dev> in another. Open `demo.ts`
in an editor. Use a large font, and a terminal wide enough for a line of evidence.

## The walk

1. **The problem.** On [useprova.dev](https://useprova.dev): a real anchor's sandbox says yes. The payment lands, the
   quote is fresh, nobody fails KYC. Then production says no, with someone's money in it. Prova says no when you ask.
2. **An anchor that fails on demand.** Open [the playground](https://useprova.dev/playground) and press **Run all
   steps**: a whole transfer, eight steps, all fine. Press **Make it fail**, pick **Customer rejected** and run again.
   The anchor is running in the tab, so there is nothing to sign up for.
3. **An app put through all of it.** In the dashboard, press **Run all scenarios**. 12 of 14 struck. A minute passed for
   the token to expire and 30 seconds of outage went by, and it took about a second.
4. **The call that caused it.** Press **Open refusals**. It lands on the 401: the token expired and the app never logged
   in again. Point at what was sent, what came back and the line that says why.
5. **The fix.** In `demo.ts`, change `demoApp()` to `demoApp({ reauthenticate: true })` and save. Press **Rerun
   refused**. The login is struck, and only the duplicate callback is left.
6. **It stays fixed.** Show the pull request comment from [Prova in CI](CI.md): the same verdicts on every change, in a
   signed report nobody can edit unseen.

Close with the one command to try: `npx useprova run --demo`.

## If something goes wrong

- **No network.** Only step 1 and 2 need it. `npx useprova anchor` serves the same playground at
  <http://localhost:8080/playground>.
- **The dashboard shows old runs.** Delete `.prova/runs` in that folder and reload.
- **Someone asks about their own anchor.** [Prova for DevTools](EXTENSION.md) checks calls to any anchor. The scenarios
  need Prova's.

## Pictures

`node scripts/og-image.mjs` draws the card a link to the site turns into. The screenshots in the README are in
`docs/images`.
