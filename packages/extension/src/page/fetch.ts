import { readRequestBody, readText } from './body.ts';
import { isToml, type Capture, type Seen } from './capture.ts';
import type { PageChannel } from './channel.ts';

export interface FetchHost {
  fetch: typeof fetch;
}

interface Hook {
  capture: Capture;
  channel: PageChannel;
  /** What relative URLs resolve against. */
  base: () => string;
  now?: () => number;
}

function requestUrl(input: RequestInfo | URL, base: string): URL | null {
  const raw = input instanceof Request ? input.url : String(input);
  return URL.canParse(raw, base) ? new URL(raw, base) : null;
}

/**
 * Wraps `fetch` so SEP calls are recorded and, when the tab is routed, a
 * stellar.toml comes from Prova. The page gets the very response it would have
 * got: requests that aren't SEP calls go straight through, untouched.
 */
export function hookFetch(host: FetchHost, { capture, channel, base, now = Date.now }: Hook): void {
  const original = host.fetch;

  const send = (input: RequestInfo | URL, init: RequestInit | undefined) =>
    Reflect.apply(original, host, init === undefined ? [input] : [input, init]) as Promise<Response>;

  async function recorded(input: RequestInfo | URL, init: RequestInit | undefined, url: URL) {
    const request = input instanceof Request ? input : null;
    const headers = new Headers(init?.headers ?? request?.headers);
    // A Request's own body can be read once, so read a copy, before it is sent.
    const body: Promise<unknown> =
      init?.body == null && request?.body
        ? request
            .clone()
            .text()
            .then(readRequestBody, () => null)
        : Promise.resolve(readRequestBody(init?.body));

    const routed = capture.route(url);
    const at = now();
    const seen = {
      at,
      method: (init?.method ?? request?.method ?? 'GET').toUpperCase(),
      url: routed ?? url,
      routedFrom: routed ? url : null,
      authorization: headers.get('authorization'),
    };
    const finish = async (rest: Pick<Seen, 'status' | 'responseBody' | 'error'>, ms: number) =>
      capture.record({ ...seen, ...rest, ms, requestBody: await body });

    let response: Response;
    try {
      response = await send(routed ? routed.href : input, init);
    } catch (err) {
      void finish({ status: 0, responseBody: null, error: messageOf(err) }, now() - at);
      throw err;
    }
    const ms = now() - at;
    void response
      .clone()
      .text()
      .then(readText, () => null)
      .then((responseBody) => finish({ status: response.status, responseBody }, ms))
      .catch(() => {});
    return response;
  }

  host.fetch = function fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = requestUrl(input, base());
    if (!url || !capture.candidate(url)) return send(input, init);
    // Only stellar.toml can be routed, and only it waits for the extension's first word.
    if (isToml(url) && !channel.settled) return channel.ready.then(() => recorded(input, init, url));
    return recorded(input, init, url);
  };
}

export const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
