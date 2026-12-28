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
        '--junit',
        'r.xml',
        '--markdown',
        'r.md',
        '--no-evidence',
        '--runs',
        'kept',
        '--timeout',
        '3',
        '-q',
        '--no-sign',
      ]),
    ).toEqual({
      kind: 'run',
      app: 'app.ts',
      demo: false,
      only: ['sep1.toml', 'sep31.refund'],
      html: 'r.html',
      json: 'r.json',
      junit: 'r.xml',
      markdown: 'r.md',
      evidence: false,
      runs: 'kept',
      timeoutMs: 3_000,
      quiet: true,
      sign: false,
      transfers: false,
    });
  });

  it('signs unless told not to', () => {
    expect(parseArgs(['run', '--demo'])).toMatchObject({ sign: true });
  });

  it('keeps runs in .prova/runs unless told not to', () => {
    expect(parseArgs(['run', '--demo'])).toMatchObject({ runs: join('.prova', 'runs') });
    expect(parseArgs(['run', '--demo', '--no-save'])).toMatchObject({ runs: null });
  });

  it('opens the dashboard with an app, the demo or only runs', () => {
    const defaults = { kind: 'dashboard', runs: join('.prova', 'runs'), port: 4310, timeoutMs: 15_000 };
    expect(parseArgs(['dashboard'])).toEqual({ ...defaults, app: null, demo: false });
    expect(parseArgs(['dashboard', 'app.ts', '--port', '5000', '--runs', 'kept', '--timeout', '2'])).toEqual({
      ...defaults,
      app: 'app.ts',
      demo: false,
      port: 5000,
      runs: 'kept',
      timeoutMs: 2_000,
    });
    expect(parseArgs(['dashboard', '--demo'])).toMatchObject({ demo: true });
  });

  it('runs the demo, lists, and scaffolds', () => {
    expect(parseArgs(['run', '--demo'])).toMatchObject({ kind: 'run', demo: true, app: null });
    expect(parseArgs(['list'])).toEqual({ kind: 'list', transfers: false });
    expect(parseArgs(['list', '--transfers'])).toEqual({ kind: 'list', transfers: true });
    expect(() => parseArgs(['list', '--all'])).toThrow('Unknown option --all');
    expect(parseArgs(['run', '--demo', '--transfers'])).toMatchObject({ transfers: true });
    expect(parseArgs(['run', '--demo'])).toMatchObject({ transfers: false });
    expect(parseArgs(['init'])).toEqual({ kind: 'init', file: 'prova.app.ts' });
    expect(parseArgs([])).toEqual({ kind: 'help' });
    expect(parseArgs(['--version'])).toEqual({ kind: 'version' });
    expect(parseArgs(['keys'])).toEqual({ kind: 'keys' });
    expect(parseArgs(['anchor'])).toEqual({ kind: 'anchor', port: null });
    expect(parseArgs(['anchor', '--port', '9000'])).toEqual({ kind: 'anchor', port: 9000 });
  });

  it.each([
    [['run'], /needs an app file/],
    [['run', 'a.ts', 'b.ts'], /One app per run/],
    [['run', 'a.ts', '--demo'], /not both/],
    [['run', '--demo', '--only'], /--only needs a value/],
    [['run', '--demo', '--timeout', '-5'], /positive number/],
    [['run', '--demo', '--loud'], /Unknown option --loud/],
    [['dashboard', '--port', 'http'], /--port must be a number/],
    [['dashboard', 'a.ts', '--demo'], /not both/],
    [['anchor', '--port', '70000'], /--port must be a number/],
    [['anchor', 'app.ts'], /Unknown option app.ts/],
    [['dashboard', '--html', 'x'], /Unknown option --html/],
    [['assay'], /Unknown command "assay"/],
  ])('explains %j', (args, message) => {
    expect(() => parseArgs(args as string[])).toThrow(UsageError);
    expect(() => parseArgs(args as string[])).toThrow(message as RegExp);
  });
});
