import type { RecordingClient } from './exchange.ts';
import { done, failed, type StepResult } from './result.ts';
import type { Session } from './session.ts';
import { anchorInfo } from './toml.ts';

/** SEP-1: reads stellar.toml and keeps the endpoints and signing key. */
export async function discover(session: Session, client: RecordingClient): Promise<StepResult> {
  const res = await client.call<string>('toml', 'GET', '/.well-known/stellar.toml', { text: true });
  if (!res.ok) return failed(`stellar.toml answered ${res.status}`, 'Is the anchor running at this address?');
  const read = anchorInfo(res.body);
  if (!read.ok) return failed(`stellar.toml has no ${read.missing.join(', ')}`);
  session.anchor = read.info;
  return done(`Signing key ${read.info.signingKey.slice(0, 6)}…, on "${read.info.networkPassphrase}"`);
}
