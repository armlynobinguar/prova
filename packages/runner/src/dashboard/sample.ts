import { mkdir, writeFile } from 'node:fs/promises';
import { Keypair } from '@stellar/stellar-sdk';
import { join } from 'node:path';
import { demoApp } from '../demo/app.ts';
import { toHtml } from '../report/html.ts';
import { newRunId } from '../runs/store.ts';
import { summarize, type StoredRun } from '../runs/types.ts';
import { runApp } from '../suite.ts';
import { SETTINGS } from '../setup/settings.ts';
import { sealOf } from '../sign/seal.ts';
import { withSignature } from '../sign/signature.ts';
import { catalogOf } from './catalog.ts';
import type { DashboardStatus, RunList, SettingsView } from './types.ts';

/** The story the sample tells: the demo app as it is, then with its login fixed and only that checked, then everything again. */
const RUNS = [
  { app: demoApp() },
  { app: demoApp({ reauthenticate: true }), only: ['sep10.jwt-expires'] },
  { app: demoApp({ reauthenticate: true }) },
];

/**
 * Writes what a live dashboard would answer under /data as plain files, from
 * real runs of the demo app, so a static site can show the dashboard.
 */
export async function writeSample(dir: string, key: Keypair = Keypair.random()): Promise<StoredRun[]> {
  await mkdir(join(dir, 'runs'), { recursive: true });
  const runs: StoredRun[] = [];
  for (const [i, { app, only }] of RUNS.entries()) {
    const report = await runApp(app, only ? { only } : {});
    const id = newRunId(report.startedAt);
    const run = withSignature<StoredRun>(
      { version: 1, id, number: i + 1, source: 'sample', commit: null, report },
      key,
    );
    await writeFile(join(dir, 'runs', `${id}.json`), JSON.stringify(run));
    const seal = {
      signer: run.signature.signer,
      digest: run.signature.digest,
      file: `prova-run-${i + 1}.json`,
    };
    await writeFile(join(dir, 'runs', `${id}.html`), toHtml(report, { seal }));
    runs.unshift(run);
  }
  const list: RunList = { runs: runs.map((r) => ({ ...summarize(r), seal: sealOf(r) })), unreadable: 0 };
  const status: DashboardStatus = { mode: 'sample', app: null, job: null };
  await writeFile(join(dir, 'runs.json'), JSON.stringify(list));
  await writeFile(join(dir, 'status.json'), JSON.stringify(status));
  const settings: SettingsView = { specs: [...SETTINGS], values: {}, problem: null };
  await writeFile(join(dir, 'scenarios.json'), JSON.stringify(catalogOf()));
  await writeFile(join(dir, 'settings.json'), JSON.stringify(settings));
  return runs;
}
