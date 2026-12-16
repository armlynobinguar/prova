import { describe, expect, it } from 'vitest';
import { PageChannel, TO_EXTENSION, TO_PAGE } from '../src/page/channel.ts';

const config = (over = {}) => JSON.stringify({ record: true, routeTo: null, endpoints: [], ...over });
const say = (target: EventTarget, detail: unknown) =>
  target.dispatchEvent(new CustomEvent(TO_PAGE, { detail }));

describe('PageChannel', () => {
  it('asks for its config at once and follows every later one', async () => {
    const target = new EventTarget();
    const asked: string[] = [];
    target.addEventListener(TO_EXTENSION, (e) => asked.push((e as CustomEvent<string>).detail));
    const channel = new PageChannel(target);
    expect(asked).toEqual(['{"type":"hello"}']);
    expect(channel.settled).toBe(false);
    say(target, config({ routeTo: 'http://localhost:8080' }));
    await channel.ready;
    expect(channel.config.routeTo).toBe('http://localhost:8080');
    say(target, config({ record: false }));
    expect(channel.config).toMatchObject({ record: false, routeTo: null });
  });

  it('ignores anything that isn’t a config', () => {
    const target = new EventTarget();
    const channel = new PageChannel(target);
    for (const bad of [null, 42, 'not json', '{}', config({ routeTo: 'nope' })]) say(target, bad);
    expect(channel.settled).toBe(false);
  });

  it('doesn’t keep a page waiting when the extension is silent', async () => {
    const channel = new PageChannel(new EventTarget(), 5);
    await channel.ready;
    expect(channel.config).toEqual({ record: true, routeTo: null, endpoints: [] });
  });
});
