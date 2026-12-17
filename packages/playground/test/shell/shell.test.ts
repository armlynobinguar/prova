import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { curlFor } from '../../src/bench/code.ts';
import { draftOf, REQUESTS, requestById } from '../../src/bench/collection.ts';
import { Shell } from '../../src/shell/shell.ts';
import { stepInfo } from '../../src/flow/steps.ts';
import { ORIGIN, world } from '../bench/world.ts';

const COPIED = 'http://localhost:8080';

/** A terminal over a real Prova anchor, keeping what it wrote. */
function terminal() {
  const w = world();
  const lines: string[] = [];
  const opened: string[] = [];
  const shell = new Shell({
    bench: w.bench,
    scenarios: w.scenarios,
    codeOrigin: COPIED,
    guided: {
      next: () => {
        const id = w.guided.nextStep();
        return id && stepInfo(id).title;
      },
      run: () => w.guided.run(w.guided.nextStep()!),
      restart: () => w.guided.reset(),
    },
    open: (id) => opened.push(id),
    print: (text) => lines.push(text),
    clear: () => (lines.length = 0),
  });
  /** Runs a line two seconds after the last, and gives what it wrote. */
  const type = async (line: string) => {
    w.advance(2);
    lines.length = 0;
    const ok = await shell.run(line);
    return { ok, text: lines.join('\n') };
  };
  return { ...w, shell, type, opened };
}

let t: ReturnType<typeof terminal>;
beforeEach(() => (t = terminal()));

describe('sending', () => {
  it('says what a request needs, then gets it first when asked', async () => {
    const without = await t.type('send transfer');
    expect(without.ok).toBe(false);
    expect(without.text).toContain('{{transfer_server}}');
    expect(without.text).toContain('Try: send transfer --fill');
    expect(t.went).toEqual([]);

    const filled = await t.type('send transfer --fill');
    expect(filled.text).toMatch(/GET \/\.well-known\/stellar\.toml {2}200/);
    expect(filled.text).toMatch(/POST \/sep31\/transactions {2}201/);
    expect(filled.text).toContain('"stellar_memo"');
    expect(filled.ok).toBe(true);
    expect(t.bench.history.lastOf('transfer')?.status).toBe(201);
  });

  it('changes a field, or leaves it out', async () => {
    await t.type('fill quote_id');
    const more = await t.type('send quote sell_amount=250 | jq -r .sell_amount');
    expect(more.text.split('\n').at(-1)).toBe('250');
    const fresh = terminal();
    const less = await fresh.type('send sender email_address= --fill && send sender-status | jq -r .status');
    expect(less.text.split('\n').at(-1)).toBe('NEEDS_INFO');
    expect(fresh.bench.history.draft('sender')).toBeUndefined();
  });

  it('has no request or command by another name', async () => {
    expect((await t.type('send nope')).text).toContain('no request “nope”');
    expect((await t.type('constructor')).text).toContain('no “constructor” here');
  });
});

describe('curl', () => {
  it('runs what Copy as gives, for every request', async () => {
    await t.type('run');
    await t.type('callback_url=https://app.example/hook');
    await t.type('fill usdc');
    for (const r of REQUESTS) {
      // A challenge logs in once, so each token needs its own.
      if (r.id === 'token') await t.type('send challenge');
      const built = t.bench.build(draftOf(r));
      if (!built.ok) throw new Error(`${r.id} isn’t ready`);
      const { ok, text } = await t.type(curlFor(built.request, ORIGIN, COPIED));
      expect([r.id, ok, text.split('\n')[0]]).toEqual([r.id, true, expect.stringMatching(/ {2}20[0-4] {2}/)]);
      expect(t.bench.history.entries[0]!.requestId).toBe(r.id);
    }
  });

  it('keeps an answer in a variable', async () => {
    await t.type('fill token');
    const line = `RATE=$(curl -G /sep38/price -d context=sep31 -d sell_asset=$(curl -s /sep38/info | jq -r '.assets[].asset' | grep stellar:USDC) -d buy_asset=iso4217:PHP -d sell_amount=10 | jq -r .price) && echo "one is $RATE"`;
    const { ok, text } = await t.type(line);
    expect(text.split('\n').at(-1)).toMatch(/^one is \d/);
    expect(ok).toBe(true);
  });

  it('reaches no other server, and keeps the token out of the history', async () => {
    await t.type('fill token');
    const before = t.went.length;
    const { text } = await t.type('curl https://example.com/ -H "Authorization: Bearer $TOKEN"');
    expect(text).toContain('only reaches its own anchor');
    expect(t.went).toHaveLength(before);
    await t.type('curl /sep12/customer -H "Authorization: Bearer $TOKEN"');
    expect(JSON.stringify(t.bench.history.entries[0])).not.toContain(t.bench.valueOf('token'));
  });

  it('says how to fill an empty $NAME', async () => {
    expect((await t.type('curl /x -H "Authorization: Bearer $TOKEN"')).text).toBe(
      '$TOKEN is empty. Fill it with: fill token',
    );
    expect((await t.type('echo $NOPE')).text).toBe('$NOPE is empty. Set it with: NOPE=…');
  });
});

describe('the rest', () => {
  it('plays the whole transfer, and again', async () => {
    const first = await t.type('run');
    expect(first.text).toContain('✓ Discover the anchor');
    expect(first.text.split('\n')).toHaveLength(8);
    expect((await t.type('run')).text.split('\n')).toHaveLength(8);
  });

  it('makes the anchor fail, says what a good app does, and puts it right', async () => {
    const on = await t.type('scenario rejected');
    expect(on.text).toMatch(/Customer rejected: Prova .+\.\nA good app .+[^.]\.$/);
    expect((await t.type('run')).ok).toBe(false);
    await t.type('send sender-status --fill');
    expect((await t.type('checks')).text).toContain('REJECTED: stop the transfer');
    expect((await t.type('scenario')).text).toContain('*  sep12.rejected');
    await t.type('scenario stop');
    expect(t.scenarios.running).toBeNull();
    expect((await t.type('scenario nope')).ok).toBe(false);
  });

  it('stops at && after a failure, and goes on after ;', async () => {
    expect((await t.type('send nope && echo no; echo yes')).text).toMatch(/“nope”.*\nyes$/s);
    expect((await t.type('echo $(send nope) after')).text).not.toContain('after');
  });

  it('shortens a token among the variables, and gives it whole when asked', async () => {
    await t.type('fill token');
    const token = t.bench.valueOf('token');
    expect((await t.type('vars')).text).not.toContain(token);
    expect((await t.type('echo $token')).text).toBe(token);
  });

  it('can be stopped in a sleep', async () => {
    const going = t.type('sleep 60; echo late');
    expect(t.shell.busy).toBe(true);
    t.shell.stop();
    expect(await going).toEqual({ ok: false, text: 'Stopped' });
    expect(t.shell.busy).toBe(false);
  });

  it('opens a request in its tab', async () => {
    await t.type('open quote');
    expect(t.opened).toEqual(['quote']);
  });

  it('runs every line the guide shows', async () => {
    const guide = readFileSync(new URL('../../../../docs/GUIDE.md', import.meta.url), 'utf8');
    const shown = /### The terminal[^]*?```bash\n([^]*?)```/.exec(guide)![1]!.trim().split('\n');
    expect(shown.length).toBeGreaterThan(5);
    for (const line of shown) expect([line, (await t.type(line)).ok]).toEqual([line, true]);
  });

  it('explains every command', async () => {
    const { text } = await t.type('help');
    for (const name of ['run', 'send', 'curl', 'scenario', 'jq', 'clear'])
      expect(text).toContain(`\n${name}`);
  });
});

describe('Tab', () => {
  it('offers commands, then what each takes', async () => {
    await t.scenarios.refresh();
    expect(t.shell.complete('sc')).toEqual({ word: 'sc', options: ['scenario'] });
    expect(t.shell.complete('ls && send quote-').options).toEqual(['quote-info', 'quote-read']);
    expect(t.shell.complete('scenario sep12.').options).toEqual(['sep12.needs-info', 'sep12.rejected']);
    expect(t.shell.complete('echo $tok').options).toEqual(['token']);
    expect(t.shell.complete('curl {{quote_s').options).toEqual(['quote_server']);
    expect(t.shell.complete('echo x').options).toEqual([]);
    expect(requestById('quote-info')).toBeDefined();
  });
});
