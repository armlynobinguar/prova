/**
 * Reads the top-level `KEY="value"` lines of a stellar.toml. Enough for the
 * endpoints and keys SEP-1 puts at the top; tables like [[CURRENCIES]] are
 * skipped rather than parsed.
 */
export function readTomlTop(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('[')) break;
    const m = /^([A-Z_][A-Z0-9_]*)\s*=\s*"((?:[^"\\]|\\.)*)"\s*(?:#.*)?$/.exec(trimmed);
    if (m) out[m[1]!] = m[2]!.replace(/\\(.)/g, '$1');
  }
  return out;
}
