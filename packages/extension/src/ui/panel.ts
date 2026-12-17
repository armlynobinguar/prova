import { fill, h } from '@prova/playground/dom';
import type { Row } from '../log/rows.ts';
import type { ScenarioView, TabView } from '../shared/view.ts';
import { ask, follow, openWelcome } from './ask.ts';
import { detail } from './detail.ts';
import { keepFocus, noAnswer, place, scenarioList, stamp } from './parts.ts';

// In DevTools the panel belongs to the inspected tab. As a page (the browser tests) it takes ?tab=.
const tabId =
  chrome.devtools?.inspectedWindow?.tabId ?? Number(new URLSearchParams(location.search).get('tab'));

const $ = (id: string) => document.getElementById(id)!;
const menu = $('menu');
const runButton = $('run') as HTMLButtonElement;

let view: TabView | null = null;
let picked: string | null = null;
let scenarios: ScenarioView | null = null;

/** The lines on screen, reused while what they say stays the same. */
let lines = new Map<string, HTMLElement>();

function drawRows(list: HTMLElement, rows: readonly Row[]): void {
  const next = new Map<string, HTMLElement>();
  for (const row of rows) {
    const key = [row.id, row.status, row.count, row.ok].join();
    const line = lines.get(key) ?? rowButton(row);
    line.setAttribute('aria-pressed', String(row.id === picked));
    next.set(key, line);
  }
  lines = next;
  place(list, [...next.values()]);
}

function rowButton(row: Row): HTMLElement {
  return h(
    'button',
    {
      type: 'button',
      class: 'row',
      'data-key': row.id,
      onclick: () => {
        picked = row.id;
        draw();
      },
    },
    stamp(row.ok),
    h('span', { class: 'method' }, row.method),
    h('span', { class: 'path', title: row.call.url }, row.path),
    row.count > 1 && h('span', { class: 'count' }, `×${row.count}`),
    h('span', { class: 'sep' }, row.sep),
    h('span', { class: `status${row.ok ? '' : ' is-bad'}` }, row.status),
  );
}

function emptyList(v: TabView): HTMLElement {
  if (!v.allowed) {
    return h(
      'div',
      { class: 'notice' },
      h(
        'p',
        {},
        h(
          'strong',
          {},
          v.site ? `Prova isn’t allowed on ${v.site} yet.` : 'Prova isn’t allowed on this page yet.',
        ),
      ),
      h('p', { class: 'quiet' }, 'It only looks at sites you allow. Nothing it sees leaves your browser.'),
      h(
        'button',
        { type: 'button', class: 'btn btn-go', onclick: () => openWelcome(v.site) },
        v.site ? `Allow ${new URL(v.site).hostname}` : 'Choose sites',
      ),
    );
  }
  return h(
    'div',
    { class: 'notice' },
    h('p', {}, h('strong', {}, 'Use your app: its SEP calls appear here.')),
    h(
      'p',
      { class: 'quiet' },
      'Each one is checked against the spec as it happens. If you allowed this site after opening it, reload the page once.',
    ),
  );
}

function draw(): void {
  if (!view) return;
  const v = view;
  const record = $('record');
  record.setAttribute('aria-pressed', String(v.recording));
  record.classList.toggle('is-on', v.recording && v.allowed);
  fill(
    record,
    h('span', { class: 'dot' }),
    !v.allowed ? 'Not allowed here' : v.recording ? 'Recording SEP calls' : 'Paused',
  );
  fill($('anchor'), v.routed ? 'stellar.toml from ' : 'anchor: ', h('span', {}, new URL(v.anchorUrl).host));

  const row = v.rows.find((r) => r.id === picked) ?? null;
  const list = $('list');
  const atEnd = list.scrollTop + list.clientHeight >= list.scrollHeight - 8;
  keepFocus(list, () => {
    if (v.rows.length > 0) drawRows(list, v.rows);
    else fill(list, emptyList(v));
  });
  if (atEnd) list.scrollTop = list.scrollHeight;
  fill(
    $('detail'),
    row ? detail(row) : h('p', { class: 'empty' }, v.rows.length > 0 ? 'Pick a call to see its checks.' : ''),
  );
}

function drawMenu(): void {
  keepFocus(menu, () =>
    fill(
      menu,
      scenarioList(scenarios, {
        start: (id) => void change(ask({ type: 'scenario:start', id })),
        stop: () => void change(ask({ type: 'scenario:stop' })),
        retry: () => void change(ask({ type: 'scenarios' })),
      }),
    ),
  );
  const active = scenarios?.ok ? scenarios.active : null;
  runButton.textContent = active ? `Running: ${active.name} ▾` : 'Run scenario ▾';
}

async function change(answer: Promise<ScenarioView | null>): Promise<void> {
  scenarios = await answer;
  drawMenu();
}

function openMenu(open: boolean): void {
  menu.hidden = !open;
  runButton.setAttribute('aria-expanded', String(open));
  if (open) void change(ask({ type: 'scenarios' }));
}

runButton.addEventListener('click', () => openMenu(menu.hidden));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || menu.hidden) return;
  openMenu(false);
  runButton.focus();
});
document.addEventListener('click', (e) => {
  // Redraws replace the clicked button, so ask the event's path, not the page as it is now.
  if (!menu.hidden && !e.composedPath().includes(menu) && e.target !== runButton) openMenu(false);
});

const live = follow(
  tabId,
  (next) => {
    const had = new Set(view?.rows.map((r) => r.id));
    view = next;
    // Bring the first problem forward, unless you are already reading something.
    const problem = next.rows.find((r) => !r.ok && !had.has(r.id));
    if (!next.rows.some((r) => r.id === picked)) picked = problem?.id ?? next.rows[0]?.id ?? null;
    draw();
  },
  () => fill($('list'), noAnswer('this tab', 'Close DevTools and open it again.')),
);

$('clear').addEventListener('click', () => void ask({ type: 'clear', tabId }).then(live.set));
$('record').addEventListener('click', () => {
  if (view?.allowed) void ask({ type: 'record', tabId, on: !view.recording }).then(live.set);
});
drawMenu();
