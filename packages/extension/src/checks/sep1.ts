import { readTomlTop } from '@prova/playground/toml';
import { PUBLIC_NETWORK } from './known.ts';
import { check, type Check, type Checker } from './types.ts';

const NEEDED = ['NETWORK_PASSPHRASE', 'SIGNING_KEY', 'WEB_AUTH_ENDPOINT', 'DIRECT_PAYMENT_SERVER'];

/** SEP-1: the toml has what a SEP-31 sender reads from it. */
export const checkToml: Checker = (call) => {
  const out: Check[] = [];
  if (call.routedFrom) {
    const { host } = new URL(call.routedFrom);
    out.push(check('routed', null, `Prova answered in place of ${host}`, 'Prova'));
  }
  if (call.status !== 200 || typeof call.responseBody !== 'string') return out;
  const top = readTomlTop(call.responseBody);
  const missing = NEEDED.filter((key) => !top[key]);
  out.push(
    missing.length === 0
      ? check('toml', true, 'Read WEB_AUTH_ENDPOINT and DIRECT_PAYMENT_SERVER', 'SEP-1')
      : check('toml', null, `This anchor’s stellar.toml has no ${missing.join(', ')}`, 'SEP-1'),
  );
  if (top.NETWORK_PASSPHRASE === PUBLIC_NETWORK)
    out.push(check('network', null, 'This anchor is on the public network: real money', 'Prova'));
  return out;
};
