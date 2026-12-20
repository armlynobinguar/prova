import type { Route } from '../route.ts';

const PAGES = {
  runs: 'Runs',
  scenarios: 'Scenarios',
  editor: 'Editor',
  settings: 'Settings',
  callbacks: 'Callbacks',
} as const;

/** What a browser tab, the history and a screen reader call the page that is open. */
export function titleOf(
  route: Route,
  runs: { open?: number | undefined; pair?: [number, number] | null },
): string {
  const name =
    route.page === 'run'
      ? runs.open === undefined
        ? 'No such run'
        : `Run ${runs.open}`
      : route.page === 'compare'
        ? runs.pair
          ? `Run ${runs.pair[0]} → ${runs.pair[1]}`
          : 'No such run'
        : PAGES[route.page];
  return `${name} · Prova`;
}
