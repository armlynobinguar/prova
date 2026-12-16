import { readRequestBody, readText } from './body.ts';
import { isToml, type Capture } from './capture.ts';
import type { PageChannel } from './channel.ts';

/** The parts of XMLHttpRequest the hook touches. */
export interface XhrClass {
  prototype: XMLHttpRequest;
}

interface Hook {
  capture: Capture;
  channel: PageChannel;
  base: () => string;
  now?: () => number;
}

interface Opened {
  method: string;
  url: URL;
  async: boolean;
  user: string | null;
  password: string | null;
  headers: [string, string][];
  aborted: boolean;
}

function responseOf(xhr: XMLHttpRequest): unknown {
  if (xhr.responseType === '' || xhr.responseType === 'text') return readText(xhr.responseText);
  return xhr.responseType === 'json' ? xhr.response : null;
}

/**
 * The same hook for XMLHttpRequest, which axios (and so the Stellar SDK) uses
 * in browsers. A routed stellar.toml is opened again on Prova's address just
 * before it is sent, with the headers the page had set.
 */
export function hookXhr(xhrClass: XhrClass, { capture, channel, base, now = Date.now }: Hook): void {
  const proto = xhrClass.prototype;
  const { open, send, setRequestHeader, abort } = proto;
  const state = new WeakMap<XMLHttpRequest, Opened>();

  proto.open = function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    async: boolean = true,
    user: string | null = null,
    password: string | null = null,
  ): void {
    state.delete(this);
    if (URL.canParse(String(url), base())) {
      const full = new URL(String(url), base());
      if (capture.candidate(full)) {
        const seen = { method: method.toUpperCase(), url: full, async, user, password };
        state.set(this, { ...seen, headers: [], aborted: false });
      }
    }
    Reflect.apply(open, this, [method, url, async, user, password]);
  } as XMLHttpRequest['open'];

  proto.setRequestHeader = function (this: XMLHttpRequest, name: string, value: string): void {
    Reflect.apply(setRequestHeader, this, [name, value]);
    state.get(this)?.headers.push([name, value]);
  };

  proto.abort = function (this: XMLHttpRequest): void {
    const opened = state.get(this);
    if (opened) opened.aborted = true;
    Reflect.apply(abort, this, []);
  };

  proto.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null): void {
    const opened = state.get(this);
    if (!opened) {
      Reflect.apply(send, this, [body]);
      return;
    }
    const go = () => {
      if (opened.aborted || state.get(this) !== opened) return;
      const routed = capture.route(opened.url);
      if (routed) {
        Reflect.apply(open, this, [opened.method, routed.href, opened.async, opened.user, opened.password]);
        for (const header of opened.headers) Reflect.apply(setRequestHeader, this, header);
      }
      const at = now();
      this.addEventListener(
        'loadend',
        () => {
          const answered = this.status !== 0;
          capture.record({
            at,
            ms: now() - at,
            method: opened.method,
            url: routed ?? opened.url,
            routedFrom: routed ? opened.url : null,
            authorization: opened.headers.find(([k]) => k.toLowerCase() === 'authorization')?.[1] ?? null,
            requestBody: readRequestBody(body),
            status: this.status,
            responseBody: answered ? responseOf(this) : null,
            ...(answered ? {} : { error: 'The request failed or was stopped' }),
          });
        },
        { once: true },
      );
      Reflect.apply(send, this, [body]);
    };
    if (isToml(opened.url) && opened.async && !channel.settled) void channel.ready.then(go);
    else go();
  };
}
