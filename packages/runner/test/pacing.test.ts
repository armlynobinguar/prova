import { describe, expect, it } from 'vitest';
import { VirtualClock } from '../src/clock.ts';
import { pacer, WARPS } from '../src/pacing.ts';

const req = (method: string, path: string) => new Request(`https://anchor.prova.test${path}`, { method });

describe('pacer', () => {
  it('lets time pass once, after the first successful matching call', () => {
    const clock = new VirtualClock(0);
    const p = pacer(clock, WARPS['sep10.jwt-expires']);
    p.after(req('POST', '/auth'), new Response(null, { status: 400 }));
    expect(clock.now()).toBe(0);
    p.after(req('POST', '/auth'), new Response(null, { status: 200 }));
    p.after(req('POST', '/auth'), new Response(null, { status: 200 }));
    expect(clock.now()).toBe(61_000);
    expect(p.records).toEqual([{ at: 0, seconds: 61, why: 'The user waits a minute after logging in' }]);
  });

  it('ignores other calls', () => {
    const clock = new VirtualClock(0);
    const p = pacer(clock, WARPS['sep38.quote-expires']);
    p.after(req('GET', '/sep38/quote'), new Response(null, { status: 200 }));
    p.after(req('POST', '/sep38/prices'), new Response(null, { status: 200 }));
    expect(clock.now()).toBe(0);
  });

  it('does nothing for scenarios without warps', () => {
    const clock = new VirtualClock(0);
    pacer(clock).after(req('POST', '/auth'), new Response(null, { status: 200 }));
    expect(clock.now()).toBe(0);
  });
});
