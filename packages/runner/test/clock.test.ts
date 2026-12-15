import { describe, expect, it } from 'vitest';
import { VirtualClock } from '../src/clock.ts';

describe('VirtualClock', () => {
  it('starts where it is told and only moves forward', () => {
    const clock = new VirtualClock(1_000);
    clock.advance(500);
    clock.advance(-200);
    clock.advance(0);
    expect(clock.now()).toBe(1_500);
  });

  it('sleeps without really waiting', async () => {
    const clock = new VirtualClock(0);
    const started = Date.now();
    await clock.sleep(60_000);
    expect(clock.now()).toBe(60_000);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('tells listeners each time it moves, until they unsubscribe', () => {
    const clock = new VirtualClock(0);
    const seen: number[] = [];
    const off = clock.onAdvance((now) => seen.push(now));
    clock.advance(10);
    off();
    clock.advance(10);
    expect(seen).toEqual([10]);
  });
});
