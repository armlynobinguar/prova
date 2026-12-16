import type { Log } from '../log/rows.ts';

/** Everything the panel and popup show about a tab. */
export interface TabView extends Log {
  /** The tab's site, e.g. "http://localhost:3000", or null when it isn't a web page or isn't known. */
  site: string | null;
  /** Whether you allowed Prova on that site. */
  allowed: boolean;
  recording: boolean;
  /** Whether stellar.toml comes from your Prova anchor in this tab. */
  routed: boolean;
  anchorUrl: string;
}

/** A scenario as the anchor lists it. */
export interface ScenarioInfo {
  id: string;
  code: string;
  group: string;
  name: string;
  does: string;
  expect: string;
}

/** What the anchor says about its scenarios, or why it couldn't be asked. */
export type ScenarioView =
  | { ok: true; anchorUrl: string; scenarios: ScenarioInfo[]; active: { id: string; name: string } | null }
  | { ok: false; anchorUrl: string; error: string };
