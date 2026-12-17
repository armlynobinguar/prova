import { fill, h } from '@prova/playground/dom';
import type { DashboardStatus } from '@prova/runner/dashboard';

/** The header's right-hand end: whether this is a sample, a live dashboard or one running an app now. */
export function renderPlace(place: HTMLElement, status: DashboardStatus | null): void {
  if (!status) return fill(place);
  const busy = status.job?.state === 'running';
  const text =
    status.mode === 'sample' ? 'Sample, made by a real run' : busy ? 'Running your app' : 'On this machine';
  fill(place, busy && h('span', { class: 'dot-busy', 'aria-hidden': 'true' }), text);
}
