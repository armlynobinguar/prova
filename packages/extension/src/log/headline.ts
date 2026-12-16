import type { Log } from './rows.ts';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** "44 SEP calls, 2 problems." */
export function headline(log: Pick<Log, 'calls' | 'problems'>): string {
  if (log.calls === 0) return 'No SEP calls yet.';
  return `${plural(log.calls, 'SEP call')}, ${log.problems === 0 ? 'all struck' : plural(log.problems, 'problem')}.`;
}
