import { describe, expect, it } from 'vitest';
import { Capture } from '../src/page/capture.ts';
import { PageChannel, TO_EXTENSION, TO_PAGE } from '../src/page/channel.ts';
import { hookXhr, type XhrClass } from '../src/page/xhr.ts';
import { IDLE_CONFIG, type PageConfig } from '../src/shared/config.ts';
import type { SepCall } from '../src/shared/call.ts';
import { ANCHOR, settle } from './world.ts';

/** As much of XMLHttpRequest as the hook uses. It answers every request with its URL and headers. */
function fakeXhr() {
  const sent: { method: string; url: string; headers: string[][]; body: unknown }[] = [];
  class FakeXhr extends EventTarget {
    responseType = '';
    responseText = '';
    status = 0;
    private request = { method: '', url: '', headers: [] as string[][], body: null as unknown };
    open(method: string, url: string) {
      this.request = { method, url: String(url), headers: [], body: null };
    }
    setRequestHeader(name: string, value: string) {
      this.request.headers.push([name, value]);
    }
    abort() {}
    send(body: unknown) {
      sent.push({ ...this.request, body });
      this.status = 200;
      this.responseText = JSON.stringify({ ok: true });
      setTimeout(() => this.dispatchEvent(new Event('loadend')), 0);
    }
  }
  return { FakeXhr, sent };
}

function page(config: Partial<PageConfig> = {}) {
  const target = new EventTarget();
  const calls: SepCall[] = [];
  target.addEventListener(TO_EXTENSION, (e) => {
    const m = JSON.parse((e as CustomEvent<string>).detail) as { type: string; call: SepCall };
    if (m.type === 'call') calls.push(m.call);
    else
      setTimeout(() => {
        const detail = JSON.stringify({ ...IDLE_CONFIG, ...config });
        target.dispatchEvent(new CustomEvent(TO_PAGE, { detail }));
      }, 5);
  });
  const { FakeXhr, sent } = fakeXhr();
  const channel = new PageChannel(target);
  hookXhr(FakeXhr as unknown as XhrClass, { capture: new Capture(channel), channel, base: () => ANCHOR });
  return { FakeXhr, sent, calls };
}

const TOML = 'https://testanchor.stellar.org/.well-known/stellar.toml';

describe('hookXhr', () => {
  it('records a call with its token’s claims and body', async () => {
    const { FakeXhr, sent, calls } = page();
    const xhr = new FakeXhr();
    xhr.open('post', '/sep31/transactions');
    xhr.setRequestHeader('Authorization', 'Bearer opaque');
    xhr.send('{"amount":"5"}');
    await settle();
    expect(sent[0]).toMatchObject({ url: '/sep31/transactions', body: '{"amount":"5"}' });
    expect(calls).toMatchObject([
      { method: 'POST', route: 'transactions', bearer: true, claims: null, requestBody: { amount: '5' } },
    ]);
  });

  it('routes stellar.toml with the page’s headers, waiting for the first config', async () => {
    const { FakeXhr, sent, calls } = page({ routeTo: ANCHOR });
    const xhr = new FakeXhr();
    xhr.open('GET', TOML);
    xhr.setRequestHeader('accept', 'text/plain');
    xhr.send(null);
    expect(sent).toEqual([]);
    await settle();
    expect(sent).toMatchObject([
      { url: `${ANCHOR}/.well-known/stellar.toml`, headers: [['accept', 'text/plain']] },
    ]);
    expect(calls[0]?.routedFrom).toBe(TOML);
  });

  it('doesn’t send a request the page aborted while it waited', async () => {
    const { FakeXhr, sent } = page({ routeTo: ANCHOR });
    const xhr = new FakeXhr();
    xhr.open('GET', TOML);
    xhr.send(null);
    xhr.abort();
    await settle();
    expect(sent).toEqual([]);
  });

  it('leaves other requests alone', async () => {
    const { FakeXhr, sent, calls } = page();
    const xhr = new FakeXhr();
    xhr.open('GET', '/api/users');
    xhr.send(null);
    expect(sent).toHaveLength(1);
    await settle();
    expect(calls).toEqual([]);
  });
});
