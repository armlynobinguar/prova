import { fill, h } from '@prova/playground/dom';
import type { Inspection } from '../model/inspect.ts';
import { eyebrow } from './parts.ts';

/** Shows one row of the timeline in full: what was sent, what came back, and what the verdict made of it. */
export function renderInspector(panel: HTMLElement, view: Inspection | null): void {
  if (!view) {
    fill(panel, eyebrow('Inspector'), h('p', { class: 'dim' }, 'Your app made no calls in this scenario.'));
    return;
  }
  fill(
    panel,
    eyebrow('Inspector'),
    h('h2', {}, view.title),
    h('p', { class: 'mono dim' }, view.when),
    h(
      'div',
      { class: `part part-${view.part.tone}` },
      eyebrow(view.part.label),
      h('p', {}, view.part.text),
      view.spec && h('a', { class: 'mono', href: view.spec.href, rel: 'noreferrer' }, view.spec.label),
    ),
    ...view.blocks.map((b) => h('section', {}, h('h3', {}, b.label), h('pre', { tabindex: 0 }, b.text))),
  );
}
