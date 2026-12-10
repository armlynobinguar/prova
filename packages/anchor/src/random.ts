/**
 * Randomness through the Web Crypto API, which Node and browsers share, so the
 * anchor runs unchanged in a browser tab (the playground's sandbox).
 */
export function uuid(): string {
  return globalThis.crypto.randomUUID();
}

/** `n` random bytes. */
export function randomBytes(n: number): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

/** `n` random bytes as lowercase hex. */
export function randomHex(n: number): string {
  return Array.from(randomBytes(n), (b) => b.toString(16).padStart(2, '0')).join('');
}
