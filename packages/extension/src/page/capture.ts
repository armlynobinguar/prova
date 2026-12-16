import { readTomlTop } from '@prova/playground/toml';
import type { SepCall } from '../shared/call.ts';
import { endpointsOf, sepRoute, TOML_PATH, type Endpoints } from '../shared/sep.ts';
import { bearerOf, claimsOf, redact } from '../shared/token.ts';
import type { PageChannel } from './channel.ts';

/** What a hook saw of one request, before anyone decided whether it matters. */
export interface Seen {
  at: number;
  ms: number;
  method: string;
  url: URL;
  routedFrom: URL | null;
  authorization: string | null;
  requestBody: unknown;
  status: number;
  responseBody: unknown;
  error?: string;
}

/** Paths worth a closer look. Everything else a page requests is left completely alone. */
const CANDIDATE = /\/(web_?)?auth$|\/sep-?\d+(\/|$)|\/transactions(_async)?$|\/_prova\/payments$/i;

/** Turns requests into SEP calls, learning the anchor's endpoints from each stellar.toml it sees. */
export class Capture {
  private learned: Endpoints[] = [];

  constructor(
    private readonly channel: PageChannel,
    private readonly newId: () => string = () => crypto.randomUUID(),
  ) {}

  private get known(): Endpoints[] {
    return [...this.learned, ...this.channel.config.endpoints];
  }

  /** Whether a request could be a SEP call, from its URL alone. */
  candidate(url: URL): boolean {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    const path = url.pathname.replace(/\/+$/, '');
    if (path.endsWith(TOML_PATH) || CANDIDATE.test(path)) return true;
    const full = url.origin + path;
    return this.known.some((e) =>
      Object.values(e).some((at) => full === at || full.startsWith(`${at as string}/`)),
    );
  }

  /** Where a stellar.toml request should go instead, or null to leave it. */
  route(url: URL): URL | null {
    const to = this.channel.config.routeTo;
    if (!to || !isToml(url) || url.origin === new URL(to).origin) return null;
    return new URL(TOML_PATH, to);
  }

  /** Keeps a request if it was a SEP call. Never throws: the page must not notice. */
  record(seen: Seen): void {
    try {
      const route = sepRoute(seen.method, seen.url, seen.requestBody, this.known);
      if (!route) return;
      if (route.route === 'toml' && seen.status === 200 && typeof seen.responseBody === 'string') {
        this.learned.unshift(endpointsOf(readTomlTop(seen.responseBody)));
      }
      const token = bearerOf(seen.authorization);
      const call: SepCall = {
        id: this.newId(),
        at: seen.at,
        ms: Math.max(0, seen.ms),
        method: seen.method,
        url: seen.url.href,
        ...(seen.routedFrom ? { routedFrom: seen.routedFrom.href } : {}),
        ...route,
        status: seen.status,
        ...(seen.error === undefined ? {} : { error: seen.error }),
        bearer: token !== null,
        claims: token === null ? null : claimsOf(token),
        requestBody: redact(seen.requestBody),
        responseBody: redact(seen.responseBody),
      };
      this.channel.send(call);
    } catch {
      // A body or URL nobody expected: losing one line of the log beats breaking the app.
    }
  }
}

export const isToml = (url: URL) => url.pathname.endsWith(TOML_PATH);
