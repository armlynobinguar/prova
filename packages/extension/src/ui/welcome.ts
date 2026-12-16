import { fill, h } from '@prova/playground/dom';
import { anchorUrl, DEFAULT_ANCHOR_URL, patternFor } from '../shared/anchor-url.ts';
import { ask } from './ask.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const LOCAL = ['http://localhost/*', 'http://127.0.0.1/*'];

/** Marks a step done: its number becomes a tick. */
function setDone(step: string, done: boolean): void {
  const card = $(step);
  card.classList.toggle('is-done', done);
  const badge = card.querySelector('.step-mark')!;
  badge.textContent = done ? '✓' : (badge as HTMLElement).dataset.n!;
}

/** "http://localhost/*" → "http://localhost" */
const label = (pattern: string) => pattern.replace(/\/\*$/, '');

async function drawSites(): Promise<void> {
  const { origins = [] } = await chrome.permissions.getAll();
  setDone('step-sites', origins.length > 0);
  fill(
    $('sites'),
    ...origins.map((pattern) =>
      h(
        'li',
        {},
        h('span', { class: 'mono' }, label(pattern)),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-sm',
            'aria-label': `Remove ${label(pattern)}`,
            onclick: () =>
              // Sites written into a test build can't be removed, which rejects.
              void chrome.permissions.remove({ origins: [pattern] }).then(drawSites, () => {}),
          },
          'Remove',
        ),
      ),
    ),
  );
}

async function drawPinned(): Promise<void> {
  const { isOnToolbar } = await chrome.action.getUserSettings();
  setDone('step-pin', isOnToolbar === true);
}

async function drawAnchor(saved: string): Promise<void> {
  const view = await ask({ type: 'anchor:set', url: saved });
  setDone('step-anchor', view?.ok === true);
  const said = $('anchor-said');
  said.className = view?.ok ? 'said is-ok' : 'said';
  said.textContent = view?.ok ? `Connected: ${view.scenarios.length} scenarios ready.` : (view?.error ?? '');
}

$('allow-local').addEventListener('click', () => {
  void chrome.permissions.request({ origins: LOCAL }).then(drawSites);
});

$('site-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>('site');
  const site = anchorUrl(input.value);
  $('site-said').textContent = site ? '' : 'Enter a web address, like https://staging.example.com';
  if (!site) return;
  void chrome.permissions.request({ origins: [patternFor(site)] }).then((granted) => {
    if (granted) input.value = '';
    return drawSites();
  });
});

$('anchor-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $<HTMLInputElement>('anchor-url');
  const url = anchorUrl(input.value);
  if (!url) {
    $('anchor-said').textContent = 'Enter your anchor’s address, like http://localhost:8080';
    return;
  }
  input.value = url;
  // Only with permission for its address can the extension read the anchor's own API.
  void chrome.permissions.request({ origins: [patternFor(url)] }).then(async (granted) => {
    if (granted) await drawAnchor(url);
    else $('anchor-said').textContent = `Without permission for ${url}, scenarios can’t be listed.`;
    await drawSites();
  });
});

const wanted = new URLSearchParams(location.search).get('site');
if (wanted && URL.canParse(wanted)) $<HTMLInputElement>('site').value = new URL(wanted).origin;

const { anchorUrl: saved } = await chrome.storage.local.get('anchorUrl');
const current = typeof saved === 'string' ? saved : DEFAULT_ANCHOR_URL;
$<HTMLInputElement>('anchor-url').value = current;

await Promise.all([drawSites(), drawPinned()]);
if (await chrome.permissions.contains({ origins: [patternFor(current)] })) await drawAnchor(current);
chrome.permissions.onAdded.addListener(() => void drawSites());
// Chrome has no event for pinning, so look now and then while the page is open.
setInterval(() => void drawPinned(), 1500);
