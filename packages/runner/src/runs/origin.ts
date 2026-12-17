import { execFileSync } from 'node:child_process';
import type { RunCommit, RunOrigin, RunSource } from './types.ts';

/** Runs git in `cwd` and returns what it printed, or null when that fails. */
export type Git = (args: string[], cwd: string) => string | null;

const git: Git = (args, cwd) => {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3_000,
    }).trim();
  } catch {
    // No git, or not a repository: the run just has no commit.
    return null;
  }
};

/** The commit `cwd` is at. CI checks out a detached commit, so its branch comes from the environment. */
export function commitAt(
  cwd: string,
  env: Record<string, string | undefined> = process.env,
  run: Git = git,
): RunCommit | null {
  const sha = run(['rev-parse', 'HEAD'], cwd);
  if (!sha) return null;
  const branch =
    env.GITHUB_HEAD_REF ||
    env.GITHUB_REF_NAME ||
    env.CI_COMMIT_REF_NAME ||
    run(['branch', '--show-current'], cwd);
  return { sha, branch: branch || null, dirty: Boolean(run(['status', '--porcelain'], cwd)) };
}

/** Where a run started from `cwd` comes from. `source` wins; otherwise CI says it is CI with the CI variable. */
export function originOf(
  cwd: string,
  o: { source?: RunSource; env?: Record<string, string | undefined>; git?: Git } = {},
): RunOrigin {
  const env = o.env ?? process.env;
  const inCi = Boolean(env.CI) && env.CI !== 'false' && env.CI !== '0';
  return { source: o.source ?? (inCi ? 'ci' : 'cli'), commit: commitAt(cwd, env, o.git) };
}
