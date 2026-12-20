import { h } from '@prova/playground/dom';
import type { DashboardStatus, Settings, SettingSpec, SettingsView } from '@prova/runner/dashboard';
import { command, eyebrow } from './parts.ts';

export interface SettingsPageView {
  status: DashboardStatus;
  view: SettingsView;
  /** What is in the fields now, saved or not. */
  draft: Settings;
  problems: string[];
  /** Said after saving, until the next edit. */
  saved: boolean;
}

export interface SettingsActions {
  edit: (key: string, value: string) => void;
  save: () => void;
  reset: () => void;
}

/** Whether the fields differ from what is saved. */
export function unsaved(draft: Settings, saved: Settings, specs: readonly SettingSpec[]): boolean {
  const value = (s: Settings, spec: SettingSpec) => (s[spec.key] ?? '').trim() || spec.default;
  return specs.some((spec) => value(draft, spec) !== value(saved, spec));
}

/** The anchor every run starts from, and a form to change it. */
export function settingsPage(v: SettingsPageView, act: SettingsActions): HTMLElement {
  const { status, view, draft, problems, saved } = v;
  const live = status.mode === 'live';
  const groups = [...new Set(view.specs.map((s) => s.group))];
  const changed = unsaved(draft, view.values, view.specs);
  const form = h(
    'form',
    {
      class: 'settings',
      novalidate: true,
      onsubmit: (e) => {
        e.preventDefault();
        act.save();
      },
    },
    ...groups.map((group) =>
      h(
        'fieldset',
        {},
        h('legend', {}, group),
        ...view.specs
          .filter((s) => s.group === group)
          .map((spec) => field(spec, draft, view.values, live, act)),
      ),
    ),
    live &&
      h(
        'div',
        { class: 'actions sticky' },
        h('button', { type: 'submit', id: 'save-settings', class: 'btn btn-go', disabled: !changed }, 'Save'),
        h(
          'button',
          {
            type: 'button',
            id: 'reset-settings',
            class: 'btn',
            disabled: Object.keys(view.values).length === 0 && !changed,
            onclick: act.reset,
          },
          'Back to the defaults',
        ),
        h(
          'span',
          { class: 'dim', 'aria-live': 'polite' },
          saved ? 'Saved. The next run uses these.' : changed ? 'Not saved yet.' : '',
        ),
      ),
  );
  return h(
    'div',
    { class: 'runs' },
    h(
      'section',
      { class: 'headline' },
      h(
        'div',
        {},
        h('h1', { tabindex: -1 }, 'Anchor settings'),
        h(
          'p',
          {},
          'Every run’s anchor starts from these. Scenarios change it on top: a 60 s token in “JWT expires mid-flow” wins over any lifetime here.',
        ),
      ),
    ),
    view.problem &&
      h('p', { class: 'alert', role: 'alert' }, `Runs use the defaults until this is fixed: ${view.problem}`),
    problems.length > 0 &&
      h(
        'section',
        { class: 'card card-bad', role: 'alert', id: 'settings-problems', tabindex: -1 },
        eyebrow('Not saved', 'bad'),
        h('ul', { class: 'problems' }, ...problems.map((p) => h('li', {}, p))),
      ),
    h(
      'div',
      { class: 'split' },
      h('section', { 'aria-label': 'Settings' }, form),
      h(
        'aside',
        {},
        live
          ? h(
              'section',
              { class: 'card' },
              eyebrow('Kept in'),
              h('p', { class: 'mono' }, '.prova/settings.json'),
              h(
                'p',
                { class: 'dim' },
                'Runs from a terminal and from CI read the same file, so commit it if your team should share it. Only what differs from the default is kept.',
              ),
            )
          : h(
              'section',
              { class: 'card' },
              eyebrow('Change them on your machine'),
              h('p', {}, 'These are the defaults. Start the dashboard to change them for your runs.'),
              command('npx useprova dashboard my-app.ts'),
            ),
      ),
    ),
  );
}

function field(
  spec: SettingSpec,
  draft: Settings,
  saved: Settings,
  live: boolean,
  act: SettingsActions,
): HTMLElement {
  const id = `setting-${spec.key}`;
  const value = draft[spec.key] ?? spec.default;
  const changed = (saved[spec.key] ?? spec.default) !== spec.default;
  const input = spec.choices
    ? h(
        'select',
        {
          id,
          disabled: !live,
          'aria-describedby': `${id}-help`,
          onchange: (e) => act.edit(spec.key, (e.target as HTMLSelectElement).value),
        },
        ...spec.choices.map((c) => h('option', { value: c, selected: c === value }, c)),
      )
    : h('input', {
        id,
        value,
        disabled: !live,
        spellcheck: 'false',
        autocomplete: 'off',
        inputmode: spec.key === 'PROVA_FIAT_RATES' ? 'text' : 'decimal',
        'aria-describedby': `${id}-help`,
        oninput: (e) => act.edit(spec.key, (e.target as HTMLInputElement).value),
      });
  return h(
    'div',
    { class: `setting${changed ? ' is-changed' : ''}` },
    h('label', { for: id }, spec.label, changed && h('span', { class: 'chip chip-changed' }, 'changed')),
    h('div', { class: 'with-unit' }, input, spec.unit && h('span', { class: 'mono dim' }, spec.unit)),
    h(
      'p',
      { id: `${id}-help`, class: 'legend' },
      `${spec.help} Default ${spec.default}. `,
      h('span', { class: 'mono' }, spec.key),
    ),
  );
}
