import { anchorUrl, DEFAULT_ANCHOR_URL } from '../shared/anchor-url.ts';
import { isSepCall } from '@prova/checks/call';
import type { PageConfig } from '../shared/config.ts';
import type { ContentMessage, Message, UiMessage } from '../shared/messages.ts';
import type { TabView } from '../shared/view.ts';
import { AnchorClient } from './anchor.ts';
import { badgeFor } from './badge.ts';
import { isAllowed, siteOf, syncScripts } from './sites.ts';
import { endpointsIn, Tabs } from './tabs.ts';

const tabs = new Tabs(chrome.storage.session);
const anchor = new AnchorClient();

async function currentAnchor(): Promise<string> {
  const { anchorUrl: saved } = await chrome.storage.local.get('anchorUrl');
  return typeof saved === 'string' ? saved : DEFAULT_ANCHOR_URL;
}

async function configFor(tabId: number): Promise<PageConfig> {
  const tab = await tabs.read(tabId);
  return {
    record: tab.recording,
    routeTo: tab.routed ? await currentAnchor() : null,
    endpoints: endpointsIn(tab.calls),
  };
}

/** Tells a tab's page about a change. A tab without our scripts has nobody listening, which is fine. */
async function pushConfig(tabId: number): Promise<void> {
  const config = await configFor(tabId);
  await chrome.tabs.sendMessage(tabId, { type: 'config', config }).catch(() => {});
}

async function showBadge(tabId: number): Promise<void> {
  const badge = badgeFor(await tabs.log(tabId));
  // The tab may have closed meanwhile.
  await Promise.all([
    chrome.action.setBadgeText({ tabId, text: badge.text }),
    chrome.action.setBadgeBackgroundColor({ tabId, color: badge.color }),
    chrome.action.setTitle({ tabId, title: badge.title }),
  ]).catch(() => {});
}

async function viewOf(tabId: number): Promise<TabView> {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const site = siteOf(tab?.url);
  const [state, log] = [await tabs.read(tabId), await tabs.log(tabId)];
  return {
    ...log,
    site,
    allowed: site !== null && (await isAllowed(site)),
    recording: state.recording,
    routed: state.routed,
    anchorUrl: await currentAnchor(),
  };
}

async function fromPage(message: ContentMessage, tabId: number): Promise<unknown> {
  if (message.type === 'hello') return configFor(tabId);
  if (!isSepCall(message.call)) return null;
  if (await tabs.add(tabId, message.call)) await showBadge(tabId);
  return null;
}

async function fromUi(message: UiMessage): Promise<unknown> {
  switch (message.type) {
    case 'view':
      return viewOf(message.tabId);
    case 'clear':
      await tabs.clear(message.tabId);
      await showBadge(message.tabId);
      return viewOf(message.tabId);
    case 'record':
      await tabs.setRecording(message.tabId, message.on);
      await pushConfig(message.tabId);
      return viewOf(message.tabId);
    case 'route':
      await tabs.setRouted(message.tabId, message.on);
      await pushConfig(message.tabId);
      return viewOf(message.tabId);
    case 'scenarios':
      return anchor.scenarios(await currentAnchor());
    case 'scenario:start':
      return anchor.start(await currentAnchor(), message.id);
    case 'scenario:stop':
      return anchor.stop(await currentAnchor());
    case 'welcome':
      return openWelcome(message.site);
    case 'anchor:set': {
      const url = anchorUrl(message.url);
      if (!url) return null;
      await chrome.storage.local.set({ anchorUrl: url });
      return anchor.scenarios(url);
    }
  }
}

async function openWelcome(site: string | null): Promise<void> {
  const query = site ? `?site=${encodeURIComponent(site)}` : '';
  await chrome.tabs.create({ url: chrome.runtime.getURL(`welcome.html${query}`) });
}

const OWN_PAGES = chrome.runtime.getURL('');

chrome.runtime.onMessage.addListener((message: Message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return false;
  const answer = (work: Promise<unknown>) => {
    work.then(reply, (err: unknown) => {
      console.error(err);
      reply(null);
    });
    return true;
  };
  // A page's relay may only report calls; switches and scenarios are for the extension's own pages.
  if (message.type === 'hello' || message.type === 'call')
    return sender.tab?.id === undefined ? false : answer(fromPage(message, sender.tab.id));
  return sender.url?.startsWith(OWN_PAGES) ? answer(fromUi(message)) : false;
});

// Chrome clears a tab's badge on navigation, but the log goes on: sign-in flows leave the page and return.
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === 'loading') void showBadge(tabId);
});
chrome.tabs.onRemoved.addListener((tabId) => void tabs.forget(tabId));

let syncing = Promise.resolve();
const sync = () => (syncing = syncing.then(syncScripts).catch((err) => console.error(err)));
chrome.permissions.onAdded.addListener(() => void sync());
chrome.permissions.onRemoved.addListener(() => void sync());
chrome.runtime.onStartup.addListener(() => void sync());
chrome.runtime.onInstalled.addListener(({ reason }) => {
  void sync();
  if (reason === 'install') void openWelcome(null);
});
