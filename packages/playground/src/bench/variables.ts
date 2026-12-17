/** {{name}} in a URL, a header or a body. */
const TOKEN = /\{\{\s*([A-Za-z_]\w*)\s*\}\}/g;

/** The names used in a text, each once, in order. */
export function namesIn(text: string): string[] {
  return [...new Set([...text.matchAll(TOKEN)].map((m) => m[1]!))];
}

export interface Resolved {
  text: string;
  /** Names that had no value. They stay in the text as {{name}}. */
  missing: string[];
}

/** Puts values in. `write` says how a value goes into the text, e.g. escaped for JSON. */
export function resolve(
  text: string,
  valueOf: (name: string) => string,
  write: (value: string) => string = (v) => v,
): Resolved {
  const missing = new Set<string>();
  const filled = text.replace(TOKEN, (whole, name: string) => {
    const value = valueOf(name);
    if (value === '') {
      missing.add(name);
      return whole;
    }
    return write(value);
  });
  return { text: filled, missing: [...missing] };
}

export interface Variable {
  name: string;
  value: string;
  /** What it is, in a few words. */
  about: string;
  /** Where the value came from: a request's id, "you", or null while it is the one it started with. */
  from: string | null;
  /** Why it is empty, when there is more to say than "nothing filled it yet". */
  why: string | null;
  /** Opens the test account it belongs to, so it is kept out of copied code. */
  secret: boolean;
}

export interface VariableSpec {
  name: string;
  about: string;
  start?: string;
  secret?: boolean;
}

/** The values requests share. Kept in memory only: a token must not outlive the page. */
export class Variables {
  private readonly all = new Map<string, Variable>();

  constructor(private readonly specs: readonly VariableSpec[]) {
    this.clear();
  }

  /** Back to how it started, without what anyone added. */
  clear(): void {
    this.all.clear();
    for (const s of this.specs)
      this.all.set(s.name, {
        name: s.name,
        value: s.start ?? '',
        about: s.about,
        from: null,
        why: null,
        secret: s.secret === true,
      });
  }

  list(): Variable[] {
    return [...this.all.values()];
  }

  get(name: string): Variable | undefined {
    return this.all.get(name);
  }

  value(name: string): string {
    return this.all.get(name)?.value ?? '';
  }

  set(name: string, value: string, from: string | null): void {
    const before = this.all.get(name);
    this.all.set(name, {
      name,
      value,
      about: before?.about ?? 'Added by you',
      from,
      why: null,
      secret: before?.secret ?? false,
    });
  }

  /** Empties a variable, saying why. */
  empty(name: string, why: string): void {
    const before = this.all.get(name);
    if (before) this.all.set(name, { ...before, value: '', from: null, why });
  }
}
