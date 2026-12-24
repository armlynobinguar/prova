import { describe, expect, it } from 'vitest';
import { parseArgs, USAGE, UsageError } from '../src/cli/args.ts';

describe('prova probe arguments', () => {
  it('reads the anchor and the defaults', () => {
    expect(parseArgs(['probe', 'testanchor.stellar.org'])).toMatchObject({
      kind: 'probe',
      target: 'testanchor.stellar.org',
      waitMs: 30_000,
      fund: false,
      callbackUrl: null,
      callbackWaitMs: 10_000,
      sign: true,
    });
  });

  it('takes reverse as another name for it', () => {
    expect(parseArgs(['reverse', 'a.example'])).toMatchObject({ kind: 'probe', target: 'a.example' });
  });

  it('reads every option', () => {
    const c = parseArgs([
      'probe',
      'a.example',
      '--only',
      'sep10, sep38.expired',
      '--wait',
      '900',
      '--fund',
      '--callback-url',
      'https://abc.trycloudflare.com/cb',
      '--callback-port',
      '4400',
      '--callback-wait',
      '30',
      '--json',
      'p.json',
      '--no-save',
      '--no-sign',
      '--quiet',
    ]);
    expect(c).toMatchObject({
      only: ['sep10', 'sep38.expired'],
      waitMs: 900_000,
      fund: true,
      callbackUrl: 'https://abc.trycloudflare.com/cb',
      callbackPort: 4400,
      callbackWaitMs: 30_000,
      json: 'p.json',
      runs: null,
      sign: false,
      quiet: true,
    });
  });

  it('says what is wrong', () => {
    expect(() => parseArgs(['probe'])).toThrow(UsageError);
    expect(() => parseArgs(['probe', 'a', 'b'])).toThrow(/One anchor at a time/);
    expect(() => parseArgs(['probe', 'a', '--wait', 'soon'])).toThrow(/seconds/);
    expect(() => parseArgs(['probe', 'a', '--bogus'])).toThrow(/Unknown option/);
  });

  it('is in the help', () => expect(USAGE).toContain('prova probe <home-domain>'));
});
