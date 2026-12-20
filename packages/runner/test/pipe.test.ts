import { EventEmitter } from 'node:events';
import { expect, it } from 'vitest';
import { endQuietlyWhenUnread } from '../src/cli/pipe.ts';

it('ends without a pass when nobody reads the output, and leaves other errors alone', () => {
  const stream = new EventEmitter();
  const codes: number[] = [];
  endQuietlyWhenUnread(stream, (code) => codes.push(code));
  stream.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
  expect(codes).toEqual([141]);
  expect(() => stream.emit('error', Object.assign(new Error('full'), { code: 'ENOSPC' }))).toThrow('full');
});
