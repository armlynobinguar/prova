import type { SepCall } from '@prova/checks/call';

/** What a page's relay sends the service worker. The tab comes from the sender, never from the message. */
export type ContentMessage = { type: 'hello' } | { type: 'call'; call: SepCall };

/** What the panel, popup and welcome page ask for. Only the extension's own pages may send these. */
export type UiMessage =
  | { type: 'view'; tabId: number }
  | { type: 'clear'; tabId: number }
  | { type: 'record'; tabId: number; on: boolean }
  | { type: 'route'; tabId: number; on: boolean }
  | { type: 'scenarios' }
  | { type: 'scenario:start'; id: string }
  | { type: 'scenario:stop' }
  | { type: 'anchor:set'; url: string }
  | { type: 'welcome'; site: string | null };

export type Message = ContentMessage | UiMessage;
