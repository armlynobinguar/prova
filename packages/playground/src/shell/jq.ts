/**
 * The part of jq that reading one answer takes: `.`, `.a.b`, `.a[0]` and
 * `.a[]`, with -r for text without its quotes.
 */
export function jq(args: readonly string[], input: string): string {
  const raw = args.includes('-r');
  const path = args.find((a) => a !== '-r') ?? '.';
  const steps = [...path.matchAll(/\.?\[(\d*)\]|\.([A-Za-z_]\w*)|\.(?=$|\[)/g)];
  if (steps.map((s) => s[0]).join('') !== path)
    throw new Error(`jq here only follows paths, such as .id or .assets[0].asset, not “${path}”`);
  let values: unknown[];
  try {
    values = [JSON.parse(input)];
  } catch {
    throw new Error(
      input.trim() === '' ? 'jq was given nothing to read' : 'jq was given something that isn’t JSON',
    );
  }
  for (const [whole, index, name] of steps) {
    if (whole === '.') continue;
    values = values.flatMap((v) => {
      if (name !== undefined) {
        if (v === null) return [null];
        if (typeof v !== 'object' || Array.isArray(v)) throw new Error(`There is no .${name} in ${kind(v)}`);
        return [(v as Record<string, unknown>)[name] ?? null];
      }
      if (index === '') {
        if (typeof v !== 'object' || v === null)
          throw new Error(`There is nothing to go through in ${kind(v)}`);
        return Object.values(v);
      }
      if (v !== null && !Array.isArray(v)) throw new Error(`There is no [${index}] in ${kind(v)}`);
      return [v?.[Number(index)] ?? null];
    });
  }
  return values.map((v) => (raw && typeof v === 'string' ? v : JSON.stringify(v, null, 2))).join('\n');
}

const kind = (v: unknown) =>
  v === null ? 'null' : Array.isArray(v) ? 'a list' : typeof v === 'object' ? 'an object' : `a ${typeof v}`;
