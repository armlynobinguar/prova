/** Where in the dashboard you are. Kept in the URL's hash, so any folder of static files can serve it. */
export type Route = { page: 'runs' } | { page: 'run'; id: string; scenario: string | null };

export function parseRoute(hash: string): Route {
  const [page, id, scenario] = hash.replace(/^#\/?/, '').split('/').map(decode);
  if (page === 'runs' && id) return { page: 'run', id, scenario: scenario || null };
  return { page: 'runs' };
}

export function hrefOf(route: Route): string {
  if (route.page === 'runs') return '#/';
  const parts = ['runs', route.id, ...(route.scenario ? [route.scenario] : [])];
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
