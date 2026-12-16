/** Where `pnpm dev` runs Prova. */
export const DEFAULT_ANCHOR_URL = 'http://localhost:8080';

/** A typed anchor address as an origin: "localhost:8080/" → "http://localhost:8080". Null when it isn't one. */
export function anchorUrl(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(text);
  const full = /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `${local ? 'http' : 'https'}://${text}`;
  if (!URL.canParse(full)) return null;
  const url = new URL(full);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  return url.origin;
}

/** The Chrome match pattern that covers a site. Patterns have no ports: localhost covers every one. */
export function patternFor(origin: string): string {
  const url = new URL(origin);
  return `${url.protocol}//${url.hostname}/*`;
}
