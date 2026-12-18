import type { Scenario } from '@prova/anchor';
import type { RunSummary } from '../runs/types.ts';
import type { BrokenScenario } from '../setup/scenario-store.ts';
import type { CustomScenario } from '../setup/scenario.ts';
import type { Settings, SettingSpec } from '../setup/settings.ts';

export type { BrokenScenario, CustomScenario, Settings, SettingSpec };
import type { Verdict } from '../types.ts';

/** A run the dashboard started, as it goes. */
export interface Job {
  state: 'running' | 'done' | 'failed';
  /** How many scenarios it will run. */
  total: number;
  finished: { id: string; name: string; verdict: Verdict }[];
  /** The stored run, once it is done. */
  runId: string | null;
  /** Why it failed, when the app couldn't be loaded or run. */
  error: string | null;
}

/** `data/status.json`: what this dashboard can do, and what it is doing. */
export interface DashboardStatus {
  /** `live` runs on your machine over your runs. `sample` is the static copy on useprova.dev. */
  mode: 'live' | 'sample';
  /** The app it can run, or null when it was started without one. */
  app: { name: string; command: string } | null;
  job: Job | null;
  /** Whether it can stamp runs on testnet. Missing on dashboards made before stamps. */
  canStamp?: boolean;
}

/** `data/runs.json`. */
export interface RunList {
  /** Newest first. */
  runs: RunSummary[];
  /** Files in the folder that aren't runs this version can read. */
  unreadable: number;
}

/** One scenario as the scenarios page shows it. */
export interface CatalogEntry {
  id: string;
  code: string;
  group: string;
  name: string;
  does: string;
  expect: string;
  /** True for one you wrote. */
  custom: boolean;
  /** The core scenario whose check judges it, for one you wrote. */
  checkAs?: string;
  /** Its steps in words: when each fires and what it changes. */
  story: { name: string; when: string; did: string[] }[];
  /** The scenario itself, to start a new one from. */
  source: Scenario | CustomScenario;
}

/** `data/scenarios.json`. */
export interface ScenarioCatalog {
  scenarios: CatalogEntry[];
  /** Files in .prova/scenarios that aren't scenarios Prova can run. */
  broken: BrokenScenario[];
}

/** `data/settings.json`: what each run's anchor starts from. */
export interface SettingsView {
  specs: SettingSpec[];
  /** Only the ones changed from the default. */
  values: Settings;
  /** Why the saved file couldn't be read, when it couldn't. Runs use the defaults meanwhile. */
  problem: string | null;
}

/** One callback the checker sent to your receiver, and what it said. */
export interface CallbackProbe {
  id: 'signed' | 'repeat' | 'wrong-key' | 'stale' | 'tampered';
  name: string;
  /** What a careful receiver answers. */
  expect: '2xx' | '4xx';
  /** Why, in a sentence. */
  why: string;
  verdict: Verdict;
  reason: string;
  /** Null when it didn't answer. */
  status: number | null;
  error: string | null;
  durationMs: number;
  request: { headers: Record<string, string>; body: string };
  /** The start of what it answered. */
  responseBody: string | null;
}

/** `POST data/callbacks/check`: how your receiver did. */
export interface ReceiverCheck {
  url: string;
  /** The key the callbacks were signed with: what your receiver should trust. */
  signingKey: string;
  probes: CallbackProbe[];
  struck: number;
  refused: number;
}
