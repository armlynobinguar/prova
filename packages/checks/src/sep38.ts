import { str } from './read.ts';
import { check, type Check, type Checker } from './types.ts';

const ASSET = /^(stellar:(native|[A-Za-z0-9]{1,12}:G[A-Z2-7]{55})|iso4217:[A-Z]{3})$/;

function checkContext(context: string | undefined): Check {
  if (context === 'sep31') return check('context', true, 'context = sep31', 'SEP-38');
  if (context === undefined) return check('context', false, 'context is missing: send sep31', 'SEP-38');
  const other = context === 'sep6' || context === 'sep24';
  return check('context', other ? null : false, `context = ${context}: SEP-31 needs sep31`, 'SEP-38');
}

/** POST /quote: a firm quote for SEP-31, with one amount and well-formed assets. */
export const checkQuote: Checker = (call) => {
  if (call.method !== 'POST') return [];
  const body = call.requestBody;
  const out = [checkContext(str(body, 'context'))];
  for (const side of ['sell_asset', 'buy_asset']) {
    if (!ASSET.test(str(body, side) ?? ''))
      out.push(check(side, false, `${side} must look like stellar:USDC:G… or iso4217:PHP`, 'SEP-38'));
  }
  const amounts = ['sell_amount', 'buy_amount'].filter((key) => str(body, key) !== undefined);
  out.push(
    amounts.length === 1
      ? check('amount', true, `Fixes one side: ${amounts[0]}`, 'SEP-38')
      : check('amount', false, 'Send exactly one of sell_amount and buy_amount', 'SEP-38'),
  );
  return out;
};
