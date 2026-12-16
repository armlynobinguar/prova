/** Reading bodies nobody promised the shape of: every getter answers undefined rather than throwing. */
export function field(body: unknown, key: string): unknown {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return undefined;
  return Object.hasOwn(body, key) ? (body as Record<string, unknown>)[key] : undefined;
}

/** A text field. Numbers count, as some clients send amounts and memos as numbers. */
export function str(body: unknown, key: string): string | undefined {
  const value = field(body, key);
  if (typeof value === 'number') return String(value);
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** The message in an anchor's error answer. */
export function errorText(body: unknown): string | undefined {
  return str(body, 'error') ?? (typeof body === 'string' && body ? body.slice(0, 160) : undefined);
}

/** The last segment of a URL's path, decoded: the id in /transactions/:id. */
export function lastSegment(url: string): string {
  const part = new URL(url).pathname.replace(/\/+$/, '').split('/').at(-1) ?? '';
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
