import { Dashboard } from './app.ts';
import { dataAt } from './data.ts';

const at = (id: string) => document.getElementById(id)!;
// The data sits next to the script, whichever folder the dashboard is served from.
new Dashboard(dataAt(new URL('data/', import.meta.url).pathname), at('place'), at('main')).start();
