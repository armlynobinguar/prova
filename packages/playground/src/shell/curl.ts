import type { Draft, Pair } from '../bench/collection.ts';

export interface Curl {
  draft: Draft;
  /** -i: the status and headers go before the body. */
  include: boolean;
}

/** Options that change nothing here: there is no progress bar, no redirect and no certificate. */
const QUIET = /^(-[sSLkfv]+|--(silent|show-error|location|insecure|compressed|fail|verbose))$/;
const LONG: Record<string, string> = {
  '--request': '-X',
  '--header': '-H',
  '--data': '-d',
  '--data-raw': '-d',
  '--data-binary': '-d',
  '--url': '--url',
  '--include': '-i',
  '--get': '-G',
  '--json': '--json',
};

/**
 * Reads curl's arguments into a request. `home` is the anchor of this page: a
 * bare /path means it, and so does `alias`, the address copied code uses.
 */
export function readCurl(args: readonly string[], home: string, alias: string): Curl {
  const headers: Pair[] = [];
  const data: string[] = [];
  let method = '';
  let url = '';
  let include = false;
  let get = false;
  const has = (name: string) => headers.some((h) => h.name.toLowerCase() === name);

  for (let i = 0; i < args.length; i++) {
    let arg = args[i]!;
    // -si is -s -i.
    if (/^-[sSLkfv]+i$|^-i[sSLkfv]+$/.test(arg)) arg = '-i';
    if (QUIET.test(arg)) continue;
    if (!arg.startsWith('-')) {
      if (url) throw new Error(`curl takes one address here, and “${arg}” is another. Is a quote missing?`);
      url = arg;
      continue;
    }
    // -XPOST is -X POST, and --request=POST is --request POST.
    const joined = /^(-[XHd])(.+)$/.exec(arg) ?? /^(--\w[\w-]*)=(.*)$/s.exec(arg);
    const option = LONG[joined?.[1] ?? arg] ?? joined?.[1] ?? arg;
    if (option === '-i') include = true;
    else if (option === '-G') get = true;
    else if (/^-[XHd]$|^--(json|url)$/.test(option)) {
      const value = joined?.[2] ?? args[++i];
      if (value === undefined) throw new Error(`curl ${arg} needs a value after it`);
      if (option === '-X') method = value.toUpperCase();
      else if (option === '--url') url = value;
      else if (option === '-H') {
        const at = value.indexOf(':');
        if (at < 1) throw new Error(`“${value}” isn’t a header. Write it as 'Name: value'`);
        headers.push({ name: value.slice(0, at).trim(), value: value.slice(at + 1).trim() });
      } else {
        if (value.startsWith('@'))
          throw new Error('There are no files here: put the data in the line itself');
        data.push(value);
        if (option === '--json' && !has('content-type'))
          headers.push({ name: 'Content-Type', value: 'application/json' });
      }
    } else throw new Error(`curl ${arg} isn’t available here. It takes -X, -H, -d, --json, -G and -i`);
  }
  if (!url) throw new Error('curl needs an address, e.g. curl /sep38/info');

  if (url.startsWith('/')) url = home + url;
  else if (!/^(\w+:\/\/|\{\{)/.test(url)) url = `http://${url}`;
  if (url === alias || url.startsWith(`${alias}/`)) url = home + url.slice(alias.length);
  let body = data.join('&');
  if (get && body) {
    url += (url.includes('?') ? '&' : '?') + body;
    body = '';
  }
  // As curl does, and a common mistake: an anchor expects JSON to say so.
  if (body && !has('content-type'))
    headers.push({ name: 'Content-Type', value: 'application/x-www-form-urlencoded' });
  return { draft: { method: method || (body ? 'POST' : 'GET'), url, params: [], headers, body }, include };
}
