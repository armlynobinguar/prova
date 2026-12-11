import { describe, expect, it } from 'vitest';
import { coreScenarios } from '../src/scenarios/core.ts';
import { testConfig } from './helpers.ts';

const config = testConfig();
const all = coreScenarios(config);

describe('core scenarios', () => {
  it('are the 14 from the design, in five groups', () => {
    expect(all).toHaveLength(14);
    const groups = new Map<string, number>();
    for (const s of all) groups.set(s.code, (groups.get(s.code) ?? 0) + 1);
    expect(Object.fromEntries(groups)).toEqual({ S1: 1, S10: 4, S12: 2, S38: 2, S31: 5 });
  });

  it('have unique ids named after their SEP', () => {
    expect(new Set(all.map((s) => s.id)).size).toBe(14);
    for (const s of all) expect(s.id.startsWith(`sep${s.code.slice(1)}.`), s.id).toBe(true);
  });

  it('say what Prova does and what a good app does', () => {
    for (const s of all) {
      expect(s.does, s.id).not.toBe('');
      expect(s.expect, s.id).not.toBe('');
    }
  });

  it('give every step a name and something to do', () => {
    for (const s of all) {
      for (const step of s.steps) {
        expect(step.name, s.id).not.toBe('');
        expect(step.do.length, `${s.id}: ${step.name}`).toBeGreaterThan(0);
      }
    }
  });

  it('leave only the baselines without steps', () => {
    expect(all.filter((s) => s.steps.length === 0).map((s) => s.id)).toEqual([
      'sep1.toml',
      'sep10.challenge',
      'sep31.happy-path',
    ]);
  });

  it('decline the first fiat pair the anchor is set up with', () => {
    const custom = coreScenarios(testConfig({ PROVA_FIAT_RATES: 'MXN:18.40' }));
    const declined = custom.find((s) => s.id === 'sep38.pair-declined')!;
    expect(declined.does).toBe('has no price for USDC to MXN');
  });
});
