import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseArgs, UsageError } from '../src/cli/args.ts';

describe('parseArgs', () => {
  it('reads a run with every option', () => {
    expect(
      parseArgs([
        'run',
        'app.ts',
        '--only',
        'sep1.toml, sep31.refund',
        '--html',
        'r.html',
        '--json',
        'r.json',
        '--no-evidence',
        '--runs',
        'kept',
        '--timeout',
        '3',
        '-q',
      ]),
    ).toEqual({
      kind: 'run',
      app: 'app.ts',
      demo: false,
      only: ['sep1.toml', 'sep31.refund'],
      html: 'r.html',
      json: 'r.json',
      evidence: false,
      runs: 'kept',
      timeoutMs: 3_000,
      quiet: true,
    });
  });

  it('keeps runs in .prova/runs unless told not to', () => {
    expect(parseArgs(['run', '--demo'])).toMatchObject({ runs: join('.prova', 'runs') });
    expect(parseArgs(['run', '--demo', '--no-save'])).toMatchObject({ runs: null });
  });

  it('runs the demo, lists, and scaffolds', () => {
    expect(parseArgs(['run', '--demo'])).toMatchObject({ kind: 'run', demo: true, app: null });
    expect(parseArgs(['list'])).toEqual({ kind: 'list' });
    expect(parseArgs(['init'])).toEqual({ kind: 'init', file: 'prova.app.ts' });
    expect(parseArgs([])).toEqual({ kind: 'help' });
  });

  it.each([
    [['run'], /needs an app file/],
    [['run', 'a.ts', 'b.ts'], /One app per run/],
    [['run', 'a.ts', '--demo'], /not both/],
    [['run', '--demo', '--only'], /--only needs a value/],
    [['run', '--demo', '--timeout', '-5'], /positive number/],
    [['run', '--demo', '--loud'], /Unknown option --loud/],
    [['assay'], /Unknown command "assay"/],
  ])('explains %j', (args, message) => {
    expect(() => parseArgs(args as string[])).toThrow(UsageError);
    expect(() => parseArgs(args as string[])).toThrow(message as RegExp);
  });
});
