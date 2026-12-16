import { describe, expect, it } from 'vitest';
import { readRequestBody, readText } from '../src/page/body.ts';
import { MAX_BODY } from '../src/shared/call.ts';

describe('readRequestBody', () => {
  it('reads JSON and every kind of form into fields', () => {
    const form = new FormData();
    form.set('first_name', 'Ana');
    form.set('photo', new File(['1234'], 'id.png'));
    expect(readRequestBody('{"amount":"1"}')).toEqual({ amount: '1' });
    expect(readRequestBody('tx=AAAA%2B&x=1')).toEqual({ tx: 'AAAA+', x: '1' });
    expect(readRequestBody(new URLSearchParams({ tx: 'A' }))).toEqual({ tx: 'A' });
    expect(readRequestBody(form)).toEqual({ first_name: 'Ana', photo: '[file id.png, 4 bytes]' });
  });

  it('names what it must not read', () => {
    expect(readRequestBody(new Blob(['abc'], { type: 'image/png' }))).toBe('[image/png, 3 bytes]');
    expect(readRequestBody(new ReadableStream())).toBe('[binary body]');
    expect(readRequestBody(undefined)).toBeNull();
  });
});

describe('readText', () => {
  it('keeps a toml as text, and cuts what is too long', () => {
    expect(readText('SIGNING_KEY="G"')).toBe('SIGNING_KEY="G"');
    expect((readText('x'.repeat(MAX_BODY + 10)) as string).length).toBe(MAX_BODY + 1);
    expect(readText('')).toBeNull();
  });
});
