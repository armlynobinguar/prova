/**
 * Exact decimal arithmetic for amounts and prices, on bigints scaled by 10^18.
 * Floating point would make `sell_amount = total_price × buy_amount` drift, and
 * SEP-38 clients check that arithmetic.
 */
export type Decimal = bigint;

const PLACES = 18;
const ONE = 10n ** BigInt(PLACES);

export type Rounding = 'down' | 'up' | 'half-up';

/** Parses a plain, non-negative decimal string such as "100" or "0.0171". Null when malformed. */
export function parseDecimal(value: string, maxPlaces = PLACES): Decimal | null {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) return null;
  const [, whole = '', fraction = ''] = match;
  if (fraction.length > maxPlaces) return null;
  return BigInt(whole) * ONE + BigInt(fraction.padEnd(PLACES, '0'));
}

/** a × b / c, rounded to 18 places. */
export function mulDiv(a: Decimal, b: Decimal, c: Decimal, rounding: Rounding = 'half-up'): Decimal {
  if (c === 0n) throw new RangeError('Division by zero');
  return divRound(a * b, c, rounding);
}

export function mul(a: Decimal, b: Decimal, rounding: Rounding = 'half-up'): Decimal {
  return mulDiv(a, b, ONE, rounding);
}

export function div(a: Decimal, b: Decimal, rounding: Rounding = 'half-up'): Decimal {
  return mulDiv(a, ONE, b, rounding);
}

/** Rounds to a number of decimal places, e.g. 7 for Stellar assets or 2 for most fiat. */
export function round(value: Decimal, places: number, rounding: Rounding = 'half-up'): Decimal {
  const step = 10n ** BigInt(PLACES - places);
  return divRound(value, step, rounding) * step;
}

/** Formats without trailing zeros: "100", "98.5", "0.0171673". At most `places` decimals. */
export function formatDecimal(value: Decimal, places = PLACES): string {
  const rounded = round(value, places);
  const whole = rounded / ONE;
  const fraction = (rounded % ONE).toString().padStart(PLACES, '0').slice(0, places).replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export function fromInt(n: number | bigint): Decimal {
  return BigInt(n) * ONE;
}

function divRound(n: bigint, d: bigint, rounding: Rounding): bigint {
  const q = n / d;
  const r = n % d;
  if (r === 0n) return q;
  if (rounding === 'down') return q;
  if (rounding === 'up') return q + 1n;
  return r * 2n >= d ? q + 1n : q;
}
