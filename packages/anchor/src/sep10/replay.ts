/**
 * Remembers challenges already exchanged for a token, until they would have
 * expired anyway, so a captured signed challenge can't be replayed.
 */
export class UsedChallenges {
  private used = new Map<string, number>();

  constructor(private readonly ttlSeconds: number) {}

  /** Marks the challenge as used. Returns false if it was used before. */
  claim(hash: string, nowSeconds: number): boolean {
    for (const [h, until] of this.used) if (until <= nowSeconds) this.used.delete(h);
    if (this.used.has(hash)) return false;
    this.used.set(hash, nowSeconds + this.ttlSeconds);
    return true;
  }
}
