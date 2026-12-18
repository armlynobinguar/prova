/** Where in the dashboard you are. Kept in the URL's hash, so any folder of static files can serve it. */
export type Route =
  | { page: 'runs' }
  | { page: 'run'; id: string; scenario: string | null }
  | { page: 'compare'; before: string; after: string }
  | { page: 'scenarios' }
  /** A new scenario, or one to change: yours by id, or a copy of a core one. */
  | { page: 'editor'; from: string | null }
  | { page: 'settings' }
  | { page: 'callbacks' };

export type Page = Route['page'];

export function parseRoute(hash: string): Route {
  const [page, a, b] = hash.replace(/^#\/?/, '').split('/').map(decode);
  if (page === 'runs' && a) return { page: 'run', id: a, scenario: b || null };
  if (page === 'compare' && a && b) return { page: 'compare', before: a, after: b };
  if (page === 'scenarios' || page === 'settings' || page === 'callbacks') return { page };
  if (page === 'editor') return { page: 'editor', from: a || null };
  return { page: 'runs' };
}

export function hrefOf(route: Route): string {
  const parts = (() => {
    switch (route.page) {
      case 'runs':
        return [];
      case 'run':
        return ['runs', route.id, ...(route.scenario ? [route.scenario] : [])];
      case 'compare':
        return ['compare', route.before, route.after];
      case 'editor':
        return ['editor', ...(route.from ? [route.from] : [])];
      default:
        return [route.page];
    }
  })();
  return `#/${parts.map(encodeURIComponent).join('/')}`;
}

function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    // A mistyped % in the address bar is a wrong id, not a crash.
    return part;
  }
}
