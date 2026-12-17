import { describe, expect, it } from 'vitest';
import { RunOrder } from '../src/order.ts';

describe('RunOrder', () => {
  it('keeps entries in the order they were added', () => {
    const order = new RunOrder();
    order.add('call:a');
    order.add('note:0');
    order.add('call:b');
    expect(order.list()).toEqual(['call:a', 'note:0', 'call:b']);
  });

  it('puts a step before the first thing seen after it fired', () => {
    let fired = 1;
    const order = new RunOrder(() => fired);
    order.add('call:a');
    fired = 3;
    order.add('call:b');
    expect(order.list()).toEqual(['step:0', 'call:a', 'step:1', 'step:2', 'call:b']);
  });

  it('holds a place for something that finishes later, and drops it if it never does', () => {
    const order = new RunOrder();
    const paid = order.hold();
    order.hold();
    order.add('note:0');
    paid('payment:p1');
    expect(order.list()).toEqual(['payment:p1', 'note:0']);
  });
});
