const MAX_BODY = 8 * 1024;

/** A body as the call log keeps it: null when empty, cut to a few kilobytes when long. */
export function keepBody(text: string): string | null {
  return text.length > MAX_BODY ? `${text.slice(0, MAX_BODY)}…` : text || null;
}

/**
 * An answer as the call log keeps it. The SEP-10 token is a working login for
 * as long as it lasts, so the log says one was given without keeping it.
 */
export function keepAnswer(path: string, text: string): string | null {
  if (path !== '/auth') return keepBody(text);
  try {
    const body = JSON.parse(text) as unknown;
    if (body && typeof body === 'object' && 'token' in body)
      return JSON.stringify({ ...body, token: '[token left out]' });
  } catch {
    // Not JSON, so not a token either.
  }
  return keepBody(text);
}
