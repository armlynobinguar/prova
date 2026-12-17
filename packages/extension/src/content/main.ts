import { isSepCall } from '@prova/checks/call';
import type { PageConfig } from '../shared/config.ts';
import type { Message } from '../shared/messages.ts';
import { parse, TO_EXTENSION, TO_PAGE, type PageMessage } from '../page/channel.ts';

// The relay: the page's hooks can't use the extension's APIs, and this script can't see the page's
// fetch, so each does half. Everything from the page is checked before it goes any further.

function readMessage(value: unknown): PageMessage | null {
  if (typeof value !== 'object' || value === null) return null;
  const m = value as { type?: unknown; call?: unknown };
  if (m.type === 'hello') return { type: 'hello' };
  return m.type === 'call' && isSepCall(m.call) ? { type: 'call', call: m.call } : null;
}

const toPage = (config: PageConfig) =>
  document.dispatchEvent(new CustomEvent(TO_PAGE, { detail: JSON.stringify(config) }));

/** Sends to the service worker. Fails quietly once the extension was updated under an open page. */
async function toExtension(message: Message): Promise<unknown> {
  try {
    return await chrome.runtime.sendMessage(message);
  } catch {
    return null;
  }
}

async function hello(): Promise<void> {
  const config = (await toExtension({ type: 'hello' })) as PageConfig | null;
  if (config) toPage(config);
}

document.addEventListener(TO_EXTENSION, (e) => {
  const message = parse((e as CustomEvent<unknown>).detail, readMessage);
  if (message?.type === 'hello') void hello();
  if (message?.type === 'call') void toExtension(message);
});

chrome.runtime.onMessage.addListener((message: { type?: string; config?: PageConfig }) => {
  if (message.type === 'config' && message.config) toPage(message.config);
});

// Whichever of the two scripts ran first, the page gets its config.
void hello();
