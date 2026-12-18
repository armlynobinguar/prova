import type { SettingSpec } from '@prova/runner/dashboard';
import { describe, expect, it } from 'vitest';
import { unsaved } from '../src/ui/settings-page.ts';

const specs: SettingSpec[] = [
  { key: 'PROVA_A', group: 'Auth · SEP-10', label: 'A', help: '', default: '10' },
  { key: 'PROVA_B', group: 'Auth · SEP-10', label: 'B', help: '', default: 'X', choices: ['X', 'Y'] },
];

describe('unsaved', () => {
  it('counts a default typed out, or a field left blank, as no change', () => {
    expect(unsaved({ PROVA_A: '10' }, {}, specs)).toBe(false);
    expect(unsaved({ PROVA_A: ' ' }, {}, specs)).toBe(false);
    expect(unsaved({ PROVA_A: '' }, { PROVA_A: '10' }, specs)).toBe(false);
  });

  it('sees a change from what is saved', () => {
    expect(unsaved({ PROVA_B: 'Y' }, {}, specs)).toBe(true);
    expect(unsaved({}, { PROVA_A: '5' }, specs)).toBe(true);
    expect(unsaved({ PROVA_A: '5' }, { PROVA_A: '5' }, specs)).toBe(false);
  });
});
