import { checkPolling } from './general.ts';
import { TRANSFER_FINAL_STATUSES, type Known } from './known.ts';
import { field, str } from './read.ts';
import type { Sep } from './sep.ts';
import { check, type Check, type Checker } from './types.ts';
import { parseUnits } from './units.ts';

type TransferSep = Extract<Sep, 'SEP-24' | 'SEP-6'>;
const sepOf = (sep: Sep): TransferSep => (sep === 'SEP-6' ? 'SEP-6' : 'SEP-24');

/** The asset, the amount and the callback, held to what GET /info said. */
function checkRequest(params: unknown, way: 'deposit' | 'withdraw', sep: TransferSep, known: Known): Check[] {
  const out: Check[] = [];
  const code = str(params, 'asset_code');
  if (!code) return [check('asset', false, 'asset_code is missing', sep)];
  const asset = known.transfers[sep].assets.get(`${way}:${code}`);
  if (!asset)
    out.push(
      check(
        'info',
        null,
        `GET /info wasn’t read in this tab: it says whether ${code} can be ${way}n and its limits`,
        sep,
      ),
    );
  else if (!asset.enabled) out.push(check('enabled', false, `/info says ${code} ${way}s are disabled`, sep));
  const amount = str(params, 'amount');
  if (amount !== undefined) {
    const units = parseUnits(amount);
    if (!units) out.push(check('amount', false, 'amount must be positive, with at most 7 decimals', sep));
    else if (
      asset &&
      ((asset.min !== null && Number(amount) < asset.min) ||
        (asset.max !== null && Number(amount) > asset.max))
    )
      out.push(
        check(
          'amount',
          false,
          `amount is outside /info’s limits: ${asset.min ?? 0} to ${asset.max ?? '∞'}`,
          sep,
        ),
      );
    else if (asset) out.push(check('amount', true, 'amount is within /info’s limits', sep));
  }
  const callback = str(params, 'on_change_callback');
  if (callback !== undefined && callback !== 'postMessage') {
    const valid = URL.canParse(callback) && /^https?:$/.test(new URL(callback).protocol);
    out.push(
      valid
        ? check('callback', true, 'on_change_callback is absolute', sep)
        : check('callback', false, 'on_change_callback must be an absolute http(s) address', sep),
    );
  }
  return out;
}

/** SEP-24 POST /transactions/:kind/interactive: a request /info allows, then a URL to open at once. */
export const checkInteractive: Checker = (call, known) => {
  if (call.method !== 'POST') return [];
  const way = /\/withdraw\/interactive/.test(call.url) ? 'withdraw' : 'deposit';
  const out = checkRequest(call.requestBody, way, 'SEP-24', known);
  if (str(call.responseBody, 'type') === 'interactive_customer_info_needed' && str(call.responseBody, 'url'))
    out.push(check('interactive', null, 'Open url in a popup or webview now: it expires', 'SEP-24'));
  return out;
};

/** SEP-24's popup: a page answered 403 or 410 means start again, not show a dead page. */
export const checkPage: Checker = (call) => {
  if (call.status === 403)
    return [check('page', null, 'The interactive URL has expired: ask for a new one', 'SEP-24')];
  if (call.status === 410) return [check('page', null, 'The transaction expired: start again', 'SEP-24')];
  return [];
};

/** SEP-6 GET /deposit and /withdraw: the required parameters, and the fields the anchor said it needs. */
export const checkProgrammatic: Checker = (call, known) => {
  if (call.method !== 'GET') return [];
  const way = call.route === 'withdraw' ? 'withdraw' : 'deposit';
  const params = Object.fromEntries(new URL(call.url).searchParams);
  const out = checkRequest(params, way, 'SEP-6', known);
  if (way === 'deposit' && !params.account)
    out.push(check('account', false, 'account is required for a deposit', 'SEP-6'));
  if (way === 'withdraw' && !params.funding_method && !params.type)
    out.push(check('funding_method', false, 'funding_method is required for a withdrawal', 'SEP-6'));
  const needs = known.transfers['SEP-6'].needs;
  if (needs.length > 0) {
    const missing = needs.filter((f) => !known.sentFields.has(f));
    out.push(
      missing.length === 0
        ? check(
            'needs-info',
            true,
            `Sent what the anchor asked for through SEP-12: ${needs.join(', ')}`,
            'SEP-6',
          )
        : check(
            'needs-info',
            false,
            `The anchor still needs ${missing.join(', ')}: send them through SEP-12 first`,
            'SEP-6',
          ),
    );
  }
  const type = str(call.responseBody, 'type');
  if (type === 'non_interactive_customer_info_needed') {
    const fields = field(call.responseBody, 'fields');
    const names = Array.isArray(fields) ? fields.join(', ') : 'more fields';
    out.push(check('customer', null, `Send ${names} through SEP-12, then ask again`, 'SEP-6'));
  }
  if (type === 'customer_info_status') {
    const status = str(call.responseBody, 'status');
    out.push(
      check(
        'customer',
        null,
        status === 'denied' ? 'The customer was denied: tell the user' : 'KYC is pending: ask again later',
        'SEP-6',
      ),
    );
  }
  return out;
};

/** GET /transaction: polled calmly, not once final, and what the status asks of the wallet. */
export const checkTransferStatus: Checker = (call, known) => {
  if (call.method !== 'GET') return [];
  const sep = sepOf(call.sep);
  const id = new URL(call.url).searchParams.get('id');
  const before = id ? known.transferStatus.get(id) : undefined;
  if (before && TRANSFER_FINAL_STATUSES.includes(before))
    return [check('final', false, `status = ${before} is final, but polling continued`, sep)];
  const out = checkPolling(call, known);
  const tx = field(call.responseBody, 'transaction');
  const status = str(tx, 'status');
  if (!status) return out;
  const asks: Record<string, string> = {
    incomplete: 'incomplete: the user hasn’t finished the interactive page',
    pending_user_transfer_start: str(tx, 'withdraw_memo')
      ? 'pending_user_transfer_start: pay amount_in to withdraw_anchor_account with withdraw_memo'
      : 'pending_user_transfer_start: waiting for the user’s funds',
    pending_customer_info_update: `pending_customer_info_update: send ${
      (field(tx, 'required_customer_info_updates') as string[] | undefined)?.join(', ') ??
      'the fields asked for'
    } through SEP-12`,
  };
  const message = str(tx, 'message');
  out.push(
    check(
      'status',
      status === 'completed' ? true : null,
      asks[status] ?? `status = ${status}${message ? `: ${message}` : ''}`,
      sep,
    ),
  );
  return out;
};

/** GET /transactions: asset_code is required. */
export const checkTransferList: Checker = (call) => {
  if (call.method !== 'GET') return [];
  const sep = sepOf(call.sep);
  return new URL(call.url).searchParams.get('asset_code')
    ? []
    : [check('asset', false, 'asset_code is required to list transactions', sep)];
};
