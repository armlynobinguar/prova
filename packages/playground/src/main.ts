import { startPlayground, whenReady } from './page.ts';

// Served by a Prova anchor: requests go to that anchor, on this page's origin.
whenReady(() => startPlayground((input, init) => fetch(input, init)));
