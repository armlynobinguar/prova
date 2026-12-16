import type { Log } from '../log/rows.ts';

export interface Badge {
  text: string;
  color: string;
  title: string;
}

/** The toolbar icon's badge: how many problems this tab has, or a lime tick when its calls are all right. */
export function badgeFor(log: Pick<Log, 'calls' | 'problems'>): Badge {
  if (log.calls === 0) return { text: '', color: '#d7ff3a', title: 'Prova' };
  if (log.problems === 0) return { text: '✓', color: '#d7ff3a', title: 'Prova: every SEP call was right' };
  const many = log.problems > 99 ? '99+' : String(log.problems);
  return {
    text: many,
    color: '#ff6a4d',
    title: `Prova: ${many} problem${log.problems === 1 ? '' : 's'} in this tab`,
  };
}
