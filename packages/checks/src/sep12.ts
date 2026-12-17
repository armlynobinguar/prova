import { checkPolling } from './general.ts';
import { field, str } from './read.ts';
import { check, type Checker } from './types.ts';

/** PUT /customer sends what the anchor last asked for. */
const checkSent: Checker = (call, known) => {
  const customer = known.customers.get(str(call.requestBody, 'id') ?? '');
  if (customer?.status !== 'NEEDS_INFO' || customer.needs.length === 0) return [];
  const missing = customer.needs.filter((name) => field(call.requestBody, name) === undefined);
  return [
    missing.length === 0
      ? check('needs-info', true, `Sends what NEEDS_INFO asked for: ${customer.needs.join(', ')}`, 'SEP-12')
      : check('needs-info', false, `The anchor still needs ${missing.join(', ')}`, 'SEP-12'),
  ];
};

/** GET /customer: says what the status asks of the app next. */
const noteStatus: Checker = (call, known) => {
  const out = checkPolling(call, known);
  const fields = field(call.responseBody, 'fields');
  const names =
    typeof fields === 'object' && fields !== null ? Object.keys(fields).join(', ') : 'more fields';
  const next: Record<string, [true | null, string]> = {
    ACCEPTED: [true, 'The customer is ACCEPTED'],
    PROCESSING: [null, 'PROCESSING: ask again in a while'],
    REJECTED: [null, 'REJECTED: stop the transfer and tell the user why'],
    NEEDS_INFO: [null, `NEEDS_INFO: ask the user for ${names}`],
  };
  const note = next[str(call.responseBody, 'status') ?? ''];
  if (note) out.push(check('status', note[0], note[1], 'SEP-12'));
  return out;
};

export const checkCustomer: Checker = (call, known) => {
  if (call.method === 'PUT') return checkSent(call, known);
  return call.method === 'GET' ? noteStatus(call, known) : [];
};
