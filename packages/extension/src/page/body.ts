import { MAX_BODY } from '@prova/checks/call';

/** Text as the JSON it holds, or as text, cut when it is too long to keep. */
export function readText(text: string): unknown {
  if (text === '') return null;
  if (text.length > MAX_BODY) return `${text.slice(0, MAX_BODY)}…`;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function isForm(text: string): boolean {
  return /^[\w.[\]-]+=[^\s]*$/.test(text);
}

/** A form's fields as an object. Files are named, never read. */
function fields(entries: Iterable<[string, FormDataEntryValue]>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of entries)
    out[key] = typeof value === 'string' ? value : `[file ${value.name || 'unnamed'}, ${value.size} bytes]`;
  return out;
}

/**
 * A request body as something to show and check: JSON and forms become objects.
 * Streams and binary bodies are only named, as reading them would use them up.
 */
export function readRequestBody(body: unknown): unknown {
  if (body === null || body === undefined) return null;
  if (typeof body === 'string') {
    const value = readText(body);
    return typeof value === 'string' && isForm(value) ? fields(new URLSearchParams(value)) : value;
  }
  if (body instanceof URLSearchParams) return fields(body);
  if (body instanceof FormData) return fields(body);
  if (body instanceof Blob) return `[${body.type || 'binary'}, ${body.size} bytes]`;
  return '[binary body]';
}
