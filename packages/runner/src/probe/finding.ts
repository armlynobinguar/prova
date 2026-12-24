import type { Finding, ProbeContext } from './types.ts';

export const struck = (reason: string, cited: string[] = []): Finding => ({
  verdict: 'struck',
  reason,
  cited,
});
export const refused = (reason: string, cited: string[] = []): Finding => ({
  verdict: 'refused',
  reason,
  cited,
});
export const unchecked = (reason: string, cited: string[] = []): Finding => ({
  verdict: 'unchecked',
  reason,
  cited,
});

/** Unchecked when there is no SEP-10 token to send, or null to go on. */
export function needToken(ctx: ProbeContext): Finding | null {
  return ctx.learned.token ? null : unchecked('Needs a SEP-10 token, and the anchor issued none');
}

/** Unchecked when the toml names no server for this SEP, or null to go on. */
export function needEndpoint(
  ctx: ProbeContext,
  key: keyof ProbeContext['learned']['endpoints'],
  name: string,
): Finding | null {
  return ctx.learned.endpoints[key] ? null : unchecked(`The stellar.toml names no ${name}`);
}

/** Seconds, for evidence: "12.5 s". */
export const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** Whether a status means the request was refused for a reason the client caused. */
export const isClientError = (status: number) => status >= 400 && status < 500;

/** Whether a status refuses a request for want of a good token. */
export const isAuthError = (status: number) => status === 401 || status === 403;
