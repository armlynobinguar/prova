import { Dashboard } from './app.ts';
import { dataAt } from './data.ts';

const at = (id: string) => document.getElementById(id)!;
// The data sits next to the script, whichever folder the dashboard is served from.
const base = new URL('data/', import.meta.url).pathname;
// `prova dashboard` has its page at the root. Only the site keeps one in a folder, at /runs.
new Dashboard(dataAt(base), at('place'), at('main'), base !== '/data/').start();
