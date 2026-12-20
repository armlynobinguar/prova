/** How many letters to add, drop or change to turn one word into the other. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}

/** The name someone most likely meant: one that contains what they typed, or a typo away. Null when none is close. */
export function closest(typed: string, names: readonly string[]): string | null {
  const word = typed.toLowerCase();
  const containing = word.length >= 3 ? names.filter((n) => n.includes(word)) : [];
  if (containing.length === 1) return containing[0]!;
  const [best] = (containing.length ? containing : names)
    .map((name) => ({ name, off: distance(word, name) }))
    .sort((a, b) => a.off - b.off);
  if (!best) return null;
  return containing.length || best.off <= Math.max(2, Math.floor(best.name.length / 4)) ? best.name : null;
}
