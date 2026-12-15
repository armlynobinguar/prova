/** Something that answers Requests: the anchor's Hono app. */
export interface Answerer {
  fetch(req: Request): Response | Promise<Response>;
}

/** Called after the anchor answers, before the app sees the response. */
export type AfterResponse = (req: Request, res: Response) => Promise<void> | void;

/**
 * A `fetch` that reaches the in-memory anchor. Requests to the anchor's host go
 * to `app` without touching the network; anything else is refused, so an app
 * that wanders off to a real server fails loudly instead of passing by luck.
 */
export function bridgeFetch(app: Answerer, anchorUrl: string, after?: AfterResponse): typeof fetch {
  const host = new URL(anchorUrl).host;
  return async (input: string | URL | Request, init?: RequestInit) => {
    const req = new Request(input, init);
    if (new URL(req.url).host !== host) {
      throw new TypeError(
        `fetch failed: ${new URL(req.url).host} is outside the Prova run (only ${host} answers)`,
      );
    }
    const res = await app.fetch(req.clone());
    if (after) await after(req, res.clone());
    return res;
  };
}
