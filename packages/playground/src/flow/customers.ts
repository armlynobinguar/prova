import type { RecordingClient } from './exchange.ts';
import { anchorError, done, failed, type StepResult } from './result.ts';
import type { Session } from './session.ts';
import { pathOf } from './toml.ts';

/** Made-up people. The data is obviously fake: this is a test anchor. */
export const SAMPLE_SENDER = {
  type: 'sep31-sender',
  first_name: 'Ana',
  last_name: 'Cruz',
  email_address: 'ana.cruz@example.com',
};

export const SAMPLE_RECEIVER = {
  type: 'sep31-receiver',
  first_name: 'Ben',
  last_name: 'Reyes',
  bank_account_number: '0012345678',
  bank_number: '010',
};

type Role = 'sender' | 'receiver';

/**
 * SEP-12: registers a customer, then reads its status back. Only ACCEPTED
 * customers can take part in a SEP-31 transaction, so anything else stops here.
 */
export async function register(session: Session, client: RecordingClient, role: Role): Promise<StepResult> {
  if (!session.anchor || !session.token) return failed('Log in first');
  const path = pathOf(session.anchor.kycServer);
  const fields = role === 'sender' ? SAMPLE_SENDER : SAMPLE_RECEIVER;

  const put = await client.call<{ id?: string }>(role, 'PUT', `${path}/customer`, {
    token: session.token,
    body: fields,
  });
  if (!put.ok || !put.body.id) return failed(anchorError(put.status, put.body));
  const id = put.body.id;

  const get = await client.call<{ status?: string; fields?: Record<string, unknown> }>(
    role,
    'GET',
    `${path}/customer?id=${encodeURIComponent(id)}&type=${fields.type}`,
    { token: session.token },
  );
  if (!get.ok) return failed(anchorError(get.status, get.body));
  const status = get.body.status ?? 'unknown';
  if (role === 'sender') session.senderId = id;
  else session.receiverId = id;

  if (status === 'ACCEPTED') return done(`${fields.first_name} ${fields.last_name} is ACCEPTED`);
  if (status === 'NEEDS_INFO') {
    return failed(
      `${fields.first_name} is NEEDS_INFO`,
      `The anchor still wants: ${Object.keys(get.body.fields ?? {}).join(', ') || 'more fields'}.`,
    );
  }
  return failed(
    `${fields.first_name} is ${status}`,
    'Only ACCEPTED customers can send or receive. Try again later or change the KYC rules.',
  );
}
