import type { CatalogEntry } from '@prova/runner/dashboard';
import { describe, expect, it } from 'vitest';
import { blankDraft, draftFrom, freeId, parseDraft, STEP_TEMPLATES, withStep } from '../src/model/draft.ts';

const core: CatalogEntry = {
  id: 'sep10.jwt-expires',
  code: 'S10',
  group: 'Auth · SEP-10',
  name: 'JWT expires mid-flow',
  does: 'd',
  expect: 'e',
  custom: false,
  story: [],
  source: {
    id: 'sep10.jwt-expires',
    code: 'S10',
    group: 'Auth · SEP-10',
    name: 'JWT expires mid-flow',
    does: 'd',
    expect: 'e',
    steps: [],
  },
};

describe('drafts', () => {
  it('picks an id nobody has', () => {
    expect(freeId('Slow KYC!', [])).toBe('custom.slow-kyc');
    expect(freeId('slow kyc', ['custom.slow-kyc', 'custom.slow-kyc-2'])).toBe('custom.slow-kyc-3');
    expect(freeId('***', [])).toBe('custom.scenario');
  });

  it('starts blank with a step to follow', () => {
    const parsed = parseDraft(blankDraft([]));
    expect(parsed.ok && parsed.value).toMatchObject({
      id: 'custom.my-scenario',
      steps: [{ name: 'Slow payout' }],
    });
  });

  it('copies a core scenario under a new id, judged by its check', () => {
    const parsed = parseDraft(draftFrom(core, []));
    expect(parsed.ok && parsed.value).toEqual({
      id: 'custom.jwt-expires-copy',
      code: 'S10',
      name: 'JWT expires mid-flow (copy)',
      does: 'd',
      expect: 'e',
      checkAs: 'sep10.jwt-expires',
      steps: [],
    });
  });

  it('opens one of yours as it is', () => {
    const mine = { ...core, id: 'custom.x', custom: true, source: { ...core.source, id: 'custom.x' } };
    expect(JSON.parse(draftFrom(mine, []))).toEqual(mine.source);
  });

  it('says where the JSON broke', () => {
    expect(parseDraft('{\n  "id": "x",\n  oops\n}')).toEqual({
      ok: false,
      error: 'Not JSON at line 3, column 3',
    });
    expect(parseDraft('[]')).toMatchObject({ ok: false });
  });

  it('adds a step from a template', () => {
    const added = withStep('{"id":"custom.x","steps":[]}', STEP_TEMPLATES[0]!.step);
    expect(JSON.parse(added!).steps).toEqual([STEP_TEMPLATES[0]!.step]);
    expect(withStep('{', STEP_TEMPLATES[0]!.step)).toBeNull();
  });
});
