import type { UiMessage } from '../shared/messages.ts';
import type { ScenarioView, TabView } from '../shared/view.ts';

type Answer<M extends UiMessage> = M['type'] extends 'view' | 'clear' | 'record' | 'route'
  ? TabView
  : ScenarioView;

/** Asks the service worker, waking it if it slept. Null when it couldn't answer. */
export async function ask<M extends UiMessage>(message: M): Promise<Answer<M> | null> {
  try {
    return ((await chrome.runtime.sendMessage(message)) as Answer<M> | undefined) ?? null;
  } catch {
    return null;
  }
}

/**
 * Keeps a tab's view fresh, calling `show` only when something changed. `lost` runs while nothing has
 * ever answered, so a window never stays blank without saying why.
 */
export function follow(tabId: number, show: (view: TabView) => void, lost: () => void, everyMs = 1000) {
  let last = '';
  const set = (view: TabView | null) => {
    const next = JSON.stringify(view);
    if (!view && !last) lost();
    if (!view || next === last) return;
    last = next;
    show(view);
  };
  const refresh = async () => set(await ask({ type: 'view', tabId }));
  void refresh();
  setInterval(() => void refresh(), everyMs);
  return { set };
}

/** The welcome page, opened on a site to allow. A panel can't ask for permissions or open tabs itself. */
export function openWelcome(site: string | null): void {
  void ask({ type: 'welcome', site });
}
