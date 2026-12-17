import type { Endpoints } from '@prova/checks/sep';

/** What the extension tells a page's hooks: whether to record, and where to route stellar.toml. */
export interface PageConfig {
  record: boolean;
  /** The Prova anchor this tab is routed to, as an origin, or null. */
  routeTo: string | null;
  /** Endpoints learned earlier in this tab, so a reload doesn't forget the anchor's paths. */
  endpoints: Endpoints[];
}

export const IDLE_CONFIG: PageConfig = { record: true, routeTo: null, endpoints: [] };

/** Reads a config that crossed into the page, or null when it isn't one. */
export function readConfig(value: unknown): PageConfig | null {
  if (typeof value !== 'object' || value === null) return null;
  const { record, routeTo, endpoints } = value as Record<string, unknown>;
  if (typeof record !== 'boolean' || !Array.isArray(endpoints)) return null;
  if (routeTo !== null && (typeof routeTo !== 'string' || !URL.canParse(routeTo))) return null;
  return { record, routeTo, endpoints: endpoints as Endpoints[] };
}
