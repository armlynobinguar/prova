import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { commitAt, originOf, type Git } from '../src/runs/origin.ts';

const repo =
  (status = '', branch = 'main'): Git =>
  (args) =>
    args[0] === 'rev-parse' ? 'abc123' : args[0] === 'branch' ? branch : status;

describe('commitAt', () => {
  it('reads the commit, the branch and whether files had changed', () => {
    expect(commitAt('.', {}, repo())).toEqual({ sha: 'abc123', branch: 'main', dirty: false });
    expect(commitAt('.', {}, repo(' M app.ts'))).toMatchObject({ dirty: true });
  });

  it('takes the branch from CI, where the checkout is detached', () => {
    expect(commitAt('.', { GITHUB_REF_NAME: 'main' }, repo('', ''))?.branch).toBe('main');
    expect(
      commitAt('.', { GITHUB_HEAD_REF: 'fix/login', GITHUB_REF_NAME: '12/merge' }, repo('', ''))?.branch,
    ).toBe('fix/login');
    expect(commitAt('.', {}, repo('', ''))?.branch).toBeNull();
  });

  it('is null outside a repository', () => {
    const dir = mkdtempSync(join(tmpdir(), 'prova-no-repo-'));
    expect(commitAt(dir, {})).toBeNull();
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('originOf', () => {
  it('tells CI from a terminal, unless told', () => {
    expect(originOf('.', { env: {}, git: repo() }).source).toBe('cli');
    expect(originOf('.', { env: { CI: 'true' }, git: repo() }).source).toBe('ci');
    expect(originOf('.', { env: { CI: 'false' }, git: repo() }).source).toBe('cli');
    expect(originOf('.', { env: { CI: 'true' }, git: repo(), source: 'dashboard' }).source).toBe('dashboard');
  });
});
