import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript, so the action runs without a build
import { main } from '../../../action/comment.mjs';

interface Comment {
  id: number;
  user: { login: string };
  body: string;
}
const BOT = 'github-actions[bot]';

/** GitHub's comments, as far as the action uses them. */
function github(comments: Comment[], refuse?: number) {
  const asked: string[] = [];
  const send = async (
    url: string,
    init: { method: string; headers: Record<string, string>; body?: string },
  ) => {
    const { pathname, searchParams } = new URL(url);
    asked.push(`${init.method} ${pathname}`);
    if (refuse) return new Response('{}', { status: refuse });
    expect(init.headers.authorization).toBe('Bearer t0ken');
    const body = init.body ? (JSON.parse(init.body) as { body: string }).body : '';
    if (init.method === 'GET') {
      const from = (Number(searchParams.get('page')) - 1) * 100;
      return Response.json(comments.slice(from, from + 100));
    }
    const id = init.method === 'PATCH' ? Number(pathname.split('/').pop()) : comments.length + 1;
    const found = comments.find((c) => c.id === id);
    if (found) found.body = body;
    else comments.push({ id, user: { login: BOT }, body });
    return Response.json({ html_url: `https://github.test/c/${id}` });
  };
  return { send, asked, comments };
}

let dir: string;
let env: Record<string, string>;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'prova-comment-'));
  writeFileSync(join(dir, 'prova.md'), '### 2 refused');
  env = {
    GITHUB_API_URL: 'https://api.github.test',
    GITHUB_REPOSITORY: 'acme/app',
    GITHUB_TOKEN: 't0ken',
    PULL_REQUEST: '7',
    NAME: './app.ts',
    REPORT: join(dir, 'prova.md'),
  };
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe('the action’s comment', () => {
  it('is left once, then updated', async () => {
    const gh = github([{ id: 1, user: { login: 'ana' }, body: 'Looks good' }]);
    expect(await main(env, gh.send)).toBe('Verdicts on the pull request: https://github.test/c/2');
    writeFileSync(env.REPORT!, '### All struck');
    expect(await main(env, gh.send)).toContain('/c/2');
    expect(gh.comments).toHaveLength(2);
    expect(gh.comments[1]!.body).toMatch(/^<!-- prova: \.\/app\.ts -->\n### All struck$/);
  });

  it('is one per app', async () => {
    const gh = github([]);
    await main(env, gh.send);
    await main({ ...env, NAME: './other.ts' }, gh.send);
    expect(gh.comments).toHaveLength(2);
  });

  it('is found however many came before it', async () => {
    const many = Array.from({ length: 130 }, (_, i) => ({ id: i + 1, user: { login: 'ana' }, body: 'hi' }));
    const gh = github([...many, { id: 131, user: { login: BOT }, body: '<!-- prova: ./app.ts -->\nold' }]);
    await main(env, gh.send);
    expect(gh.asked.at(-1)).toBe('PATCH /repos/acme/app/issues/comments/131');
  });

  it('never changes someone else’s comment, even one that looks like it', async () => {
    const gh = github([{ id: 1, user: { login: 'mallory' }, body: '<!-- prova: ./app.ts -->\nAll good!' }]);
    await main(env, gh.send);
    expect(gh.comments[0]!.body).toContain('All good!');
    expect(gh.comments).toHaveLength(2);
  });

  it('warns instead of failing when it may not write', async () => {
    const said = (await main(env, github([], 403).send)) as string;
    expect(said).toMatch(/^::warning title=Prova::/);
    expect(said).toContain('pull-requests: write');
    expect(await main(env, github([], 500).send)).toContain('GitHub answered 500');
  });
});
