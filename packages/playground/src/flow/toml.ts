/** What the playground needs from the anchor's stellar.toml. */
export interface AnchorInfo {
  networkPassphrase: string;
  signingKey: string;
  webAuthEndpoint: string;
  kycServer: string;
  quoteServer: string;
  directPaymentServer: string;
}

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

const REQUIRED: [keyof AnchorInfo, string][] = [
  ['networkPassphrase', 'NETWORK_PASSPHRASE'],
  ['signingKey', 'SIGNING_KEY'],
  ['webAuthEndpoint', 'WEB_AUTH_ENDPOINT'],
  ['kycServer', 'KYC_SERVER'],
  ['quoteServer', 'ANCHOR_QUOTE_SERVER'],
  ['directPaymentServer', 'DIRECT_PAYMENT_SERVER'],
];

/** The anchor's info, or the toml keys that are missing. */
export function anchorInfo(text: string): { ok: true; info: AnchorInfo } | { ok: false; missing: string[] } {
  const top = readTomlTop(text);
  const missing = REQUIRED.filter(([, key]) => !top[key]).map(([, key]) => key);
  if (missing.length > 0) return { ok: false, missing };
  const info = Object.fromEntries(
    REQUIRED.map(([field, key]) => [field, top[key]!]),
  ) as unknown as AnchorInfo;
  return { ok: true, info };
}

/** The path part of an endpoint URL, so the playground calls its own origin. */
export function pathOf(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname.replace(/\/+$/, '');
  } catch {
    return url.replace(/\/+$/, '');
  }
}
