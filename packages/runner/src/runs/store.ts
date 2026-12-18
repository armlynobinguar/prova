import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Keypair } from '@stellar/stellar-sdk';
import { sealOf } from '../sign/seal.ts';
import { withSignature } from '../sign/signature.ts';
import type { ReportStamp } from '../stamp/stamp.ts';
import type { RunReport } from '../types.ts';
import { summarize, type RunOrigin, type RunSummary, type StoredRun } from './types.ts';

/** Where runs are kept unless told otherwise, under the folder the command runs in. */
export const DEFAULT_RUNS_DIR = join('.prova', 'runs');

const ID = /^\d{8}T\d{9}Z-[0-9a-f]{6}$/;

/** "20261217T061500123Z-a1b2c3": sorts by time, is safe in a file name and a URL, and two runs in one millisecond differ. */
export function newRunId(startedAt: string): string {
  return `${startedAt.replace(/[-:.]/g, '')}-${randomBytes(3).toString('hex')}`;
}

/** Whether a file's contents are a run this version can show. */
function isRun(value: unknown): value is StoredRun {
  const run = value as Partial<StoredRun> | null;
  return (
    typeof run === 'object' &&
    run !== null &&
    run.version === 1 &&
    typeof run.id === 'string' &&
    typeof run.number === 'number' &&
    run.report?.version === 1 &&
    Array.isArray(run.report.results)
  );
}

/**
 * Runs on disk, one JSON file each, evidence included. Plain files need no
 * database, survive a crash halfway through another run, and can be copied
 * from a CI artifact into the folder to open them in the dashboard.
 */
export class RunStore {
  /** Summaries by file, so a list only reads what changed since the last one. */
  private readonly seen = new Map<string, { stamp: string; summary: RunSummary | null }>();

  constructor(readonly dir: string) {}

  /** Saves a finished run and returns it with its id and number, signed with `key` when there is one. */
  async save(report: RunReport, origin: RunOrigin, key?: Keypair): Promise<StoredRun> {
    await this.prepare();
    const { runs } = await this.list();
    const number = Math.max(0, ...runs.map((r) => r.number)) + 1;
    const body: StoredRun = { version: 1, id: newRunId(report.startedAt), number, ...origin, report };
    const run: StoredRun = key ? withSignature(body, key) : body;
    await writeFile(join(this.dir, `${run.id}.json`), JSON.stringify(run), { flag: 'wx' });
    return run;
  }

  /** Every run, newest first, and how many files couldn't be read as one. */
  async list(): Promise<{ runs: RunSummary[]; unreadable: number }> {
    const names = await this.files();
    for (const known of this.seen.keys()) if (!names.includes(known)) this.seen.delete(known);
    const summaries = await Promise.all(names.map((name) => this.summary(name)));
    const runs = summaries.filter((s) => s !== null).sort((a, b) => (a.id < b.id ? 1 : -1));
    return { runs, unreadable: summaries.length - runs.length };
  }

  /** One run with its evidence, or null when there is none by that id. */
  async get(id: string): Promise<StoredRun | null> {
    // The id comes from a URL: anything but an id could name a file somewhere else.
    if (!ID.test(id)) return null;
    return this.read(`${id}.json`);
  }

  /** Puts a stamp in a kept run, leaving its signature as it is. Null when there is no such run. */
  async addStamp(id: string, stamp: ReportStamp): Promise<StoredRun | null> {
    const run = await this.get(id);
    if (!run) return null;
    const stamped = { ...run, stamp };
    await writeFile(join(this.dir, `${id}.json`), JSON.stringify(stamped));
    return stamped;
  }

  private async prepare(): Promise<void> {
    const created = await mkdir(this.dir, { recursive: true });
    // Runs hold the app's request bodies: keep a folder Prova made out of git.
    if (created !== undefined) await writeFile(join(this.dir, '.gitignore'), '*\n');
  }

  private async files(): Promise<string[]> {
    try {
      return (await readdir(this.dir)).filter((name) => name.endsWith('.json') && ID.test(name.slice(0, -5)));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }
  }

  private async summary(name: string): Promise<RunSummary | null> {
    const info = await stat(join(this.dir, name)).catch(() => null);
    if (!info) return null;
    const stamp = `${info.mtimeMs}:${info.size}`;
    const known = this.seen.get(name);
    if (known?.stamp === stamp) return known.summary;
    const run = await this.read(name);
    const summary = run && { ...summarize(run), seal: sealOf(run) };
    this.seen.set(name, { stamp, summary });
    return summary;
  }

  private async read(name: string): Promise<StoredRun | null> {
    try {
      const value = JSON.parse(await readFile(join(this.dir, name), 'utf8')) as unknown;
      return isRun(value) && `${value.id}.json` === name ? value : null;
    } catch {
      return null;
    }
  }
}
