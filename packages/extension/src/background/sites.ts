const SCRIPTS = [
  // Document start in both worlds, so the hooks are in place before the app's first request.
  { id: 'prova-relay', js: ['content.js'], world: 'ISOLATED' },
  { id: 'prova-page', js: ['page.js'], world: 'MAIN' },
] as const;

/** The site a tab is on, or null for pages that aren't websites. */
export function siteOf(url: string | undefined): string | null {
  if (!url || !URL.canParse(url)) return null;
  const { protocol, origin } = new URL(url);
  return protocol === 'http:' || protocol === 'https:' ? origin : null;
}

/** The match patterns you allowed. Nothing runs anywhere else. */
export async function allowedPatterns(): Promise<string[]> {
  const { origins = [] } = await chrome.permissions.getAll();
  return origins.filter((o) => /^(https?|\*):\/\//.test(o));
}

export function isAllowed(site: string): Promise<boolean> {
  return chrome.permissions.contains({ origins: [`${site.replace(/:\d+$/, '')}/*`] });
}

/** Puts the page scripts on exactly the sites you allowed, after any change to them. */
export async function syncScripts(): Promise<void> {
  const matches = await allowedPatterns();
  const ids = SCRIPTS.map((s) => s.id as string);
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids });
  if (registered.length > 0)
    await chrome.scripting.unregisterContentScripts({ ids: registered.map((s) => s.id) });
  if (matches.length === 0) return;
  await chrome.scripting.registerContentScripts(
    SCRIPTS.map((s) => ({
      id: s.id,
      js: [...s.js],
      world: s.world,
      matches,
      runAt: 'document_start' as const,
      allFrames: true,
    })),
  );
}
