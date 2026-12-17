/** A Stellar amount ("100.5") in stroops (1005000000n), or null when it isn't one. */
export function parseUnits(amount: string): bigint | null {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(amount.trim());
  if (!m) return null;
  return BigInt(m[1]!) * 10_000_000n + BigInt((m[2] ?? '').padEnd(7, '0'));
}

/** Whether a string is a positive Stellar amount. */
export function isAmount(amount: string): boolean {
  const u = parseUnits(amount);
  return u !== null && u > 0n;
}
