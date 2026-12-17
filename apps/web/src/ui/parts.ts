import { h } from '@prova/playground/dom';
import type { Verdict } from '@prova/runner';

/** "Refused 12/14", in the verdict's colour. */
export function verdictChip(counts: { struck: number; refused: number }): HTMLElement {
  const verdict: Verdict = counts.refused > 0 ? 'refused' : 'struck';
  const word = verdict === 'struck' ? 'Struck' : 'Refused';
  return h(
    'span',
    { class: `chip chip-${verdict}` },
    `${word} ${counts.struck}/${counts.struck + counts.refused}`,
  );
}

/** A hallmark with a SEP's code, struck in lime or refused in coral. */
export function hallmark(code: string, verdict: Verdict): HTMLElement {
  return h('span', { class: `hall hall-${verdict}`, 'aria-hidden': 'true' }, code);
}

/** A command to type, with a button that copies it. */
export function command(text: string): HTMLElement {
  const copy = h('button', { type: 'button', class: 'btn' }, 'Copy command');
  copy.addEventListener('click', () => {
    navigator.clipboard.writeText(text).then(
      () => (copy.textContent = 'Copied'),
      () => (copy.textContent = 'Copy failed'),
    );
    setTimeout(() => (copy.textContent = 'Copy command'), 1500);
  });
  return h('div', { class: 'actions' }, h('code', { class: 'cmd' }, text), copy);
}

export const eyebrow = (text: string, tone = '') => h('span', { class: `eyebrow ${tone}`.trim() }, text);
