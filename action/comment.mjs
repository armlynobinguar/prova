// Puts the verdicts on the pull request: one comment per app, updated by each run rather than added to.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Who GITHUB_TOKEN comments as. Only its own comments are ever changed, whatever anyone else's say. */
const BOT = 'github-actions[bot]';

/** Finds the comment an earlier run left and updates it, or leaves a new one. */
export async function comment({ api, repository, pullRequest, token, name, report, send = fetch }) {
  // In a comment of its own in the Markdown, so it doesn't show. `--` would end that early.
  const marker = `<!-- prova: ${name.replace(/[^\w./ ]+/g, '_')} -->`;
  const body = `${marker}\n${report}`;
  const call = async (method, path, data) => {
    const res = await send(`${api}/repos/${repository}${path}`, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'x-github-api-version': '2022-11-28',
      },
      ...(data && { body: JSON.stringify(data) }),
    });
    if (!res.ok) throw Object.assign(new Error(`GitHub answered ${res.status}`), { status: res.status });
    return res.json();
  };

  for (let page = 1; ; page++) {
    const list = await call('GET', `/issues/${pullRequest}/comments?per_page=100&page=${page}`);
    const mine = list.find((c) => c.user?.login === BOT && c.body?.startsWith(marker));
    if (mine) return (await call('PATCH', `/issues/comments/${mine.id}`, { body })).html_url;
    if (list.length < 100) break;
  }
  return (await call('POST', `/issues/${pullRequest}/comments`, { body })).html_url;
}

/** A comment that can't be left never decides the job: the verdicts are in its summary too. */
export async function main(env = process.env, send = fetch) {
  try {
    const url = await comment({
      api: env.GITHUB_API_URL ?? 'https://api.github.com',
      repository: env.GITHUB_REPOSITORY,
      pullRequest: Number(env.PULL_REQUEST),
      token: env.GITHUB_TOKEN,
      name: env.NAME ?? '',
      report: readFileSync(env.REPORT, 'utf8'),
      send,
    });
    return `Verdicts on the pull request: ${url}`;
  } catch (e) {
    const why =
      e.status === 403
        ? 'the job may not write to it. Add “pull-requests: write” to its permissions. Pull requests from forks never can'
        : e.message;
    return `::warning title=Prova::Couldn’t comment on the pull request: ${why}`;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log(await main());
