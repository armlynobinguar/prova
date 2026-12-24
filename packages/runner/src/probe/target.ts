/** Where a probe goes: the anchor's home and its stellar.toml. */
export interface Target {
  /** What was asked for, as given. */
  input: string;
  /** https://anchor.example.com, or http://localhost:8080 for one on this machine. */
  origin: string;
  /** The SEP-10 home domain: the host the toml is served from, port included. */
  homeDomain: string;
  tomlUrl: string;
  /** True for localhost, 127.0.0.1 and [::1]: the only anchors Prova talks to over plain http. */
  local: boolean;
}

export class TargetError extends Error {}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** Whether a host is this machine. */
export function isLocalHost(hostname: string): boolean {
  return LOCAL_HOSTS.has(hostname) || hostname.endsWith('.localhost');
}

/**
 * Whether Prova may call this URL: https anywhere, plain http only on this
 * machine. An anchor's endpoints carry tokens and customer data, so a toml
 * that points at http elsewhere is a finding, not something to follow.
 */
export function isAllowedUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.username || url.password) return false;
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && isLocalHost(url.hostname);
}

/**
 * Reads `testanchor.stellar.org`, `https://testanchor.stellar.org`, the toml's
 * own URL, or `localhost:8080`. Refuses anything Prova shouldn't probe.
 */
export function parseTarget(input: string): Target {
  const given = input.trim();
  if (given === '')
    throw new TargetError('Name the anchor to probe, e.g. prova probe testanchor.stellar.org');
  const bare = !/^[a-z][a-z0-9+.-]*:\/\//i.test(given);
  const host = bare ? given.split('/')[0]! : '';
  const guess = bare ? `${isLocalHost(host.replace(/:\d+$/, '')) ? 'http' : 'https'}://${given}` : given;
  if (!URL.canParse(guess)) throw new TargetError(`"${given}" isn't a home domain or a URL`);
  const url = new URL(guess);
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    throw new TargetError(`Prova probes anchors over https, not ${url.protocol.replace(':', '')}`);
  if (!isAllowedUrl(url.href))
    throw new TargetError(
      `Prova probes anchors over https only (plain http is fine for localhost): got ${url.origin}`,
    );
  const local = isLocalHost(url.hostname);
  return {
    input: given,
    origin: url.origin,
    homeDomain: url.host,
    tomlUrl: `${url.origin}/.well-known/stellar.toml`,
    local,
  };
}
