/** Maps a request path to the SEP that owns it. */
export function sepForPath(path: string): string {
  if (path === '/.well-known/stellar.toml') return 'SEP-1';
  if (path === '/auth' || path.startsWith('/auth/')) return 'SEP-10';
  if (path.startsWith('/sep12')) return 'SEP-12';
  if (path.startsWith('/sep38')) return 'SEP-38';
  if (path.startsWith('/sep31')) return 'SEP-31';
  if (path === '/sep24' || path.startsWith('/sep24/')) return 'SEP-24';
  if (path === '/sep6' || path.startsWith('/sep6/')) return 'SEP-6';
  return 'other';
}
