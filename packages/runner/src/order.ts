/**
 * The order things happened in during a run. The run's clock only moves when
 * the app waits, so most of a run shares one timestamp and times alone can't
 * say whether a note came before or after a call. Each entry names one piece
 * of evidence:
 *
 * - `call:<id>`, `callback:<id>` and `payment:<id>` by their record's id;
 * - `step:<n>`, `note:<n>` and `warp:<n>` by their place in that list.
 */
export type OrderEntry = `${'call' | 'callback' | 'payment' | 'step' | 'note' | 'warp'}:${string | number}`;

export class RunOrder {
  private readonly slots: { entry: OrderEntry | null }[] = [];
  private steps = 0;

  /** `firedSteps` says how many scenario steps have fired: they happen inside the anchor, so they are noticed on the next entry. */
  constructor(private readonly firedSteps: () => number = () => 0) {}

  add(entry: OrderEntry): void {
    this.noticeSteps();
    this.slots.push({ entry });
  }

  /** Holds a place for something that has begun and only gets its id once it's done. */
  hold(): (entry: OrderEntry) => void {
    this.noticeSteps();
    const slot: { entry: OrderEntry | null } = { entry: null };
    this.slots.push(slot);
    return (entry) => (slot.entry = entry);
  }

  list(): OrderEntry[] {
    this.noticeSteps();
    return this.slots.flatMap((s) => (s.entry ? [s.entry] : []));
  }

  private noticeSteps(): void {
    for (const fired = this.firedSteps(); this.steps < fired; this.steps++)
      this.slots.push({ entry: `step:${this.steps}` });
  }
}
