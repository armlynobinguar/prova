import { fill, h } from '@prova/playground/dom';
import { headline } from '../log/headline.ts';
import type { Row } from '../log/rows.ts';
import { patternFor } from '../shared/anchor-url.ts';
import type { ScenarioView, TabView } from '../shared/view.ts';
import { ask, follow, openWelcome } from './ask.ts';
import { keepFocus, marks, noAnswer, scenarioList, stamp } from './parts.ts';

const root = document.getElementById('popup')!;
const LATEST = 6;

let view: TabView | null = null;
let scenarios: ScenarioView | null = null;
let screen: 'tab' | 'scenarios' = 'tab';
let howToOpen = false;
let justAllowed = false;

async function currentTab(): Promise<number | null> {
  // The browser tests open the popup as a page and name the tab.
  const named = new URLSearchParams(location.search).get('tab');
  if (named) return Number(named);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id ?? null;
}

const tabId = await currentTab();

function latest(row: Row): HTMLElement {
  return h(
    'li',
    { class: 'latest' },
    stamp(row.ok),
    h(
      'span',
      { class: 'path', title: row.title },
      row.method === '—' ? row.path : `${row.method} ${row.path}`,
      row.count > 1 && ` ×${row.count}`,
    ),
    h('span', { class: 'sep' }, row.sep.replace('SEP-', 'S')),
  );
}

async function allow(site: string): Promise<void> {
  // Must be the first thing a click does, or Chrome won't show its question.
  justAllowed = await chrome.permissions.request({ origins: [patternFor(site)] });
  if (justAllowed && tabId !== null) live?.set(await ask({ type: 'view', tabId }));
  draw();
}

/** What stands in for the log when there is nothing to show yet. */
function nothingYet(v: TabView): HTMLElement {
  if (v.site === null)
    return h('div', { class: 'notice' }, h('p', {}, 'Open your app in this tab to check its SEP calls.'));
  const { site } = v;
  if (!v.allowed)
    return h(
      'div',
      { class: 'notice' },
      h('p', {}, 'Allow this site to see its SEP calls here, each checked against the spec.'),
      h('p', { class: 'quiet' }, 'Prova only looks at sites you allow, and nothing leaves your browser.'),
      h(
        'button',
        { type: 'button', class: 'btn btn-go', 'data-key': 'allow', onclick: () => void allow(site) },
        `Allow ${new URL(site).hostname}`,
      ),
    );
  return h(
    'div',
    { class: 'notice' },
    h(
      'p',
      {},
      justAllowed ? 'Allowed. Reload the page to start.' : 'Use your app: its SEP calls appear here.',
    ),
    h(
      'button',
      { type: 'button', class: 'btn', 'data-key': 'reload', onclick: () => void chrome.tabs.reload(tabId!) },
      'Reload the page',
    ),
  );
}

function tabScreen(v: TabView): HTMLElement[] {
  const rows = v.rows.slice(-LATEST).reverse();
  return [
    h(
      'div',
      { class: 'block' },
      h('p', { class: 'eyebrow' }, v.site ? `This tab · ${new URL(v.site).host}` : 'This tab'),
      h('h1', {}, headline(v)),
    ),
    h('div', { class: 'block' }, marks(v.marks)),
    h(
      'div',
      { class: 'grow' },
      rows.length > 0 && h('h2', { class: 'eyebrow' }, 'Latest calls'),
      rows.length > 0 ? h('ul', { class: 'plain' }, ...rows.map(latest)) : nothingYet(v),
    ),
    h(
      'div',
      { class: 'foot' },
      h(
        'div',
        { class: 'switch-line' },
        h('span', { id: 'route-label' }, 'Send this tab to your Prova anchor'),
        h('button', {
          type: 'button',
          role: 'switch',
          class: 'switch',
          'data-key': 'route',
          'aria-checked': String(v.routed),
          'aria-labelledby': 'route-label',
          disabled: !v.allowed,
          onclick: () => void ask({ type: 'route', tabId: tabId!, on: !v.routed }).then(live!.set),
        }),
      ),
      v.routed &&
        h(
          'p',
          { class: 'quiet' },
          `stellar.toml now comes from ${new URL(v.anchorUrl).host}. Reload so your app reads it again.`,
        ),
      howToOpen &&
        h('p', { class: 'quiet', role: 'status' }, 'Press F12 (⌥⌘I on a Mac), then pick the Prova tab.'),
      h(
        'div',
        { class: 'buttons' },
        h(
          'button',
          { type: 'button', class: 'btn btn-go', 'data-key': 'scenarios', onclick: () => show('scenarios') },
          'Run a scenario',
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn',
            'data-key': 'devtools',
            onclick: () => {
              howToOpen = true;
              draw();
            },
          },
          'Open in DevTools',
        ),
      ),
    ),
  ];
}

function scenarioScreen(): HTMLElement[] {
  return [
    h(
      'div',
      { class: 'block back' },
      h('button', { type: 'button', class: 'btn', 'data-key': 'back', onclick: () => show('tab') }, '← Back'),
      h('h1', { class: 'small' }, 'Scenarios'),
    ),
    h(
      'div',
      { class: 'grow' },
      scenarioList(scenarios, {
        start: (id) => void change(ask({ type: 'scenario:start', id })),
        stop: () => void change(ask({ type: 'scenario:stop' })),
        retry: () => void change(ask({ type: 'scenarios' })),
      }),
    ),
  ];
}

async function change(answer: Promise<ScenarioView | null>): Promise<void> {
  scenarios = await answer;
  draw();
}

function show(next: typeof screen): void {
  screen = next;
  draw();
  if (next === 'scenarios') void change(ask({ type: 'scenarios' }));
}

function draw(): void {
  if (!view) return;
  const v = view;
  document.getElementById('rec')!.hidden = !(v.allowed && v.recording);
  keepFocus(root, () => fill(root, ...(screen === 'tab' ? tabScreen(v) : scenarioScreen())));
}

document.getElementById('settings')!.addEventListener('click', () => openWelcome(view?.site ?? null));

const lost = () => fill(root, noAnswer('this tab', 'Open your app in a normal tab and try again.'));

const live =
  tabId === null
    ? null
    : follow(
        tabId,
        (next) => {
          view = next;
          draw();
        },
        lost,
      );
if (tabId === null) lost();
