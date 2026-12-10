/** How a step ended: what it found, or what went wrong and how to fix it. */
export type StepResult =
  { ok: true; summary: string; skipped?: boolean } | { ok: false; error: string; hint?: string };

export const done = (summary: string): StepResult => ({ ok: true, summary });
export const skipped = (summary: string): StepResult => ({ ok: true, summary, skipped: true });
export const failed = (error: string, hint?: string): StepResult =>
  hint === undefined ? { ok: false, error } : { ok: false, error, hint };

/** The `error` an anchor answered with, or the status when it sent none. */
export function anchorError(status: number, body: unknown): string {
  if (
    body &&
    typeof body === 'object' &&
    'error' in body &&
    typeof (body as { error: unknown }).error === 'string'
  ) {
    return (body as { error: string }).error;
  }
  return `The anchor answered ${status}`;
}
