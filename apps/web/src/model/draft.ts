import type { CatalogEntry } from '@prova/runner/dashboard';

/** A scenario being written, as the editor's text. */
export type Draft = Record<string, unknown> & { id?: unknown; steps?: unknown };

export type Parsed = { ok: true; value: Draft } | { ok: false; error: string };

const text = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** An id like `custom.slow-kyc` that none of `taken` has. */
export function freeId(base: string, taken: readonly string[]): string {
  const slug =
    base
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'scenario';
  let id = `custom.${slug}`;
  for (let n = 2; taken.includes(id); n++) id = `custom.${slug}-${n}`;
  return id;
}

/** A new scenario to fill in: one step, so the shape is there to follow. */
export function blankDraft(taken: readonly string[]): string {
  return text({
    id: freeId('my-scenario', taken),
    code: 'S31',
    name: 'Payout takes two minutes',
    does: 'keeps paid transactions pending_receiver for 120 s',
    expect: 'keeps polling, then shows the transfer as completed',
    checkAs: 'sep31.happy-path',
    steps: [
      {
        name: 'Slow payout',
        when: { on: 'start' },
        do: [{ set: 'sep31', to: { deliverySeconds: 120 } }],
      },
    ],
  });
}

/** One of yours as it is, or a core one copied under a new id and judged by its check. */
export function draftFrom(entry: CatalogEntry, taken: readonly string[]): string {
  if (entry.custom) return text(entry.source);
  // Left out, so the copy is listed under yours.
  const rest: Record<string, unknown> = { ...entry.source };
  delete rest.group;
  return text({
    ...rest,
    id: freeId(`${entry.id.split('.')[1] ?? entry.id}-copy`, taken),
    name: `${entry.name} (copy)`,
    checkAs: entry.id,
  });
}

/** Reads the editor's text, saying where JSON broke when it did. */
export function parseDraft(source: string): Parsed {
  try {
    const value = JSON.parse(source) as unknown;
    if (typeof value !== 'object' || value === null || Array.isArray(value))
      return { ok: false, error: 'A scenario is one JSON object: { "id": …, "steps": [] }' };
    return { ok: true, value: value as Draft };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    const at = /position (\d+)/.exec(message);
    if (!at) return { ok: false, error: `Not JSON: ${message}` };
    const before = source.slice(0, Number(at[1]));
    const line = before.split('\n').length;
    const column = before.length - before.lastIndexOf('\n');
    return { ok: false, error: `Not JSON at line ${line}, column ${column}` };
  }
}

/** Steps to add with a click, each one a common way to break an app. */
export const STEP_TEMPLATES: readonly { label: string; step: unknown }[] = [
  {
    label: 'Tokens expire',
    step: {
      name: 'Tokens last 30 s',
      when: { on: 'start' },
      do: [{ set: 'auth', to: { jwtTtlSeconds: 30 } }],
    },
  },
  {
    label: 'KYC is slow',
    step: {
      name: 'Review takes 90 s',
      when: { on: 'start' },
      do: [{ set: 'kyc', to: { processingSeconds: 90 } }],
    },
  },
  {
    label: 'Quotes expire',
    step: {
      name: 'Quotes last 5 s',
      when: { on: 'start' },
      do: [{ set: 'market', to: { quoteTtlSeconds: 5 } }],
    },
  },
  {
    label: 'Outage on a request',
    step: {
      name: 'Down for 20 s',
      when: { on: 'request', path: '/sep31/transactions', method: 'POST' },
      do: [{ outage: { seconds: 20, paths: ['/sep31'], status: 503 } }],
    },
  },
  {
    label: 'Callbacks twice',
    step: {
      name: 'Every callback twice',
      when: { on: 'start' },
      do: [{ set: 'sep31', to: { callbackCopies: 2 } }],
    },
  },
  {
    label: 'Payout fails',
    step: {
      name: 'Payout errors once paid',
      when: { on: 'status', status: 'pending_receiver' },
      do: [{ set: 'sep31', to: { payout: { status: 'error', message: 'The receiving bank is closed' } } }],
    },
  },
];

/** The text with one more step, or null when the text isn't a scenario to add to. */
export function withStep(source: string, step: unknown): string | null {
  const parsed = parseDraft(source);
  if (!parsed.ok) return null;
  const steps = Array.isArray(parsed.value.steps) ? parsed.value.steps : [];
  return text({ ...parsed.value, steps: [...steps, structuredClone(step)] });
}
