import { describe, expect, it } from 'vitest';
import { appsIn, marks, standing } from '../src/model/now.ts';
import { summary } from './fixtures.ts';

// Newest first, as the server lists them.
const runs = [
  summary(3, { 'sep10.jwt-expires': true }),
  summary(2, { 'sep1.toml': false }, { app: 'Other' }),
  summary(1, { 'sep31.refund': false, 'sep1.toml': true, 'sep10.jwt-expires': false }),
];

describe('standing', () => {
  it('leaves out a run changed after signing, and keeps an unsigned one', () => {
    const edited = summary(
      2,
      { 'sep1.toml': true },
      { seal: { state: 'changed', signer: null, message: '' } },
    );
    const old = summary(
      1,
      { 'sep1.toml': false },
      { seal: { state: 'unsigned', signer: null, message: '' } },
    );
    expect(standing([edited, old], 'Acme').map((o) => [o.verdict, o.runNumber])).toEqual([['refused', 1]]);
  });

  it('takes each scenario’s newest verdict and says which run gave it', () => {
    expect(standing(runs, 'Acme').map((o) => [o.id, o.verdict, o.runNumber])).toEqual([
      ['sep1.toml', 'struck', 1],
      ['sep10.jwt-expires', 'struck', 3],
      ['sep31.refund', 'refused', 1],
    ]);
  });

  it('keeps apps apart', () => {
    expect(appsIn(runs)).toEqual(['Acme', 'Other']);
    expect(standing(runs, 'Other').map((o) => o.verdict)).toEqual(['refused']);
  });
});

describe('marks', () => {
  it('counts per SEP, in the order a transfer meets them', () => {
    expect(marks(standing(runs, 'Acme'))).toEqual([
      { code: 'S1', name: 'Discovery', struck: 1, total: 1 },
      { code: 'S10', name: 'Auth', struck: 1, total: 1 },
      { code: 'S31', name: 'Payments', struck: 0, total: 1 },
    ]);
  });
});
