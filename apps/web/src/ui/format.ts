/** "+61.0 s": when something happened in a run. */
export const offset = (ms: number) => `+${(ms / 1000).toFixed(1)} s`;

/** "0.4 s", "1 m 48 s": how long a run took. */
export function duration(ms: number): string {
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)} m ${String(seconds % 60).padStart(2, '0')} s`;
}

const STEPS: [limit: number, size: number, unit: Intl.RelativeTimeFormatUnit][] = [
  [3_600_000, 60_000, 'minute'],
  [86_400_000, 3_600_000, 'hour'],
  [7 * 86_400_000, 86_400_000, 'day'],
];
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** "just now", "5 minutes ago", "yesterday", then the date. */
export function ago(iso: string, now: number): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return iso;
  const past = Math.max(0, now - at);
  if (past < 60_000) return 'just now';
  for (const [limit, size, unit] of STEPS)
    if (past < limit) return relative.format(-Math.floor(past / size), unit);
  return new Date(at).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** A kept body, indented when it is JSON. One cut short in the log isn't, and stays as it is. */
export function pretty(body: string): string {
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}

/** A path with its long ids shortened, so a row stays on one line. The inspector shows it whole. */
export const shorten = (title: string) =>
  title
    .replace(/\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '$1…')
    .replace(/\b(G[A-Z2-7]{5})[A-Z2-7]{46}([A-Z2-7]{4})\b/g, '$1…$2');
