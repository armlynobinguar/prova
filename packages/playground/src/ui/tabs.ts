import { fill, h } from './dom.ts';

export interface TabItem {
  id: string;
  /** The element it shows. */
  panel: string;
  label: (Node | string)[];
  /** Called to close it. Left out for one that stays. */
  close?: () => void;
  /** What the close button is called, e.g. "Close Get a firm quote". */
  closeLabel?: string;
}

/**
 * A row of tabs: one stop for the Tab key, arrows between them, Delete to
 * close. Tabs are kept and changed in place, so the one with the keyboard
 * keeps it through a redraw.
 */
export class Tabs {
  private readonly made = new Map<
    string,
    { wrap: HTMLElement; tab: HTMLButtonElement; close: HTMLElement | null }
  >();
  private items: TabItem[] = [];

  constructor(
    private readonly root: HTMLElement,
    /** `moved` when the arrows got there: the keyboard stays in the row. */
    private readonly pick: (id: string, moved: boolean) => void,
  ) {
    root.setAttribute('role', 'tablist');
    root.addEventListener('keydown', (e) => this.onKey(e));
  }

  set(items: TabItem[], active: string): void {
    this.items = items;
    const wraps = items.map((item) => {
      const made = this.made.get(item.id) ?? this.make(item);
      fill(made.tab, ...item.label);
      made.tab.setAttribute('aria-controls', item.panel);
      made.tab.setAttribute('aria-selected', String(item.id === active));
      made.tab.tabIndex = item.id === active ? 0 : -1;
      return made.wrap;
    });
    for (const [id, { wrap }] of this.made)
      if (!items.some((i) => i.id === id)) {
        wrap.remove();
        this.made.delete(id);
      }
    wraps.forEach((el, i) => {
      if (this.root.children[i] !== el) this.root.insertBefore(el, this.root.children[i] ?? null);
    });
  }

  focus(id: string): void {
    this.made.get(id)?.tab.focus();
  }

  /** Scrolls the row, never the page, to a tab. */
  reveal(id: string): void {
    const wrap = this.made.get(id)?.wrap;
    if (!wrap) return;
    const { left, right } = wrap.getBoundingClientRect();
    const row = this.root.getBoundingClientRect();
    if (left < row.left) this.root.scrollLeft -= row.left - left;
    else if (right > row.right) this.root.scrollLeft += right - row.right;
  }

  private make(item: TabItem) {
    const { id } = item;
    const tab = h('button', {
      type: 'button',
      role: 'tab',
      id: `tab-${this.root.id}-${id}`,
      onclick: () => this.pick(id, false),
    });
    const close = item.close
      ? h(
          'button',
          {
            type: 'button',
            class: 'tab-close',
            // Delete on the tab does the same, so this is no extra stop for the keyboard.
            tabindex: -1,
            'aria-label': item.closeLabel,
            onclick: () => this.items.find((i) => i.id === id)?.close?.(),
          },
          '×',
        )
      : null;
    if (close) tab.setAttribute('aria-keyshortcuts', 'Delete');
    const wrap = h('div', { class: 'tab', role: 'presentation' }, tab, close);
    const made = { wrap, tab, close };
    this.made.set(id, made);
    return made;
  }

  private onKey(e: KeyboardEvent): void {
    const i = this.items.findIndex((t) => this.made.get(t.id)?.tab === e.target);
    if (i === -1) return;
    const last = this.items.length - 1;
    const to = { ArrowRight: i === last ? 0 : i + 1, ArrowLeft: i === 0 ? last : i - 1, Home: 0, End: last }[
      e.key
    ];
    if (to !== undefined) {
      e.preventDefault();
      const { id } = this.items[to]!;
      this.pick(id, true);
      this.focus(id);
    } else if (e.key === 'Delete' && this.items[i]!.close) {
      e.preventDefault();
      this.items[i]!.close!();
    }
  }
}
