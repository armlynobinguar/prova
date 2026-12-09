import { describe, expect, it } from 'vitest';
import { readBody, text } from '../src/body.ts';

function req(body: string | URLSearchParams | FormData, type?: string) {
  return new Request('http://x/', {
    method: 'PUT',
    body,
    headers: type ? { 'content-type': type } : {},
  });
}

describe('readBody', () => {
  it('reads JSON and turns numbers into strings', async () => {
    const result = await readBody(req(JSON.stringify({ a: 'x', n: 5, gone: null }), 'application/json'));
    expect(result).toEqual({ ok: true, fields: { a: 'x', n: '5' } });
  });

  it('reads form-encoded fields', async () => {
    const result = await readBody(req(new URLSearchParams({ a: 'x' })));
    expect(result).toEqual({ ok: true, fields: { a: 'x' } });
  });

  it('keeps files from multipart bodies', async () => {
    const form = new FormData();
    form.set('first_name', 'Ana');
    form.set('photo_id_front', new File(['jpeg'], 'id.jpg', { type: 'image/jpeg' }));
    const result = await readBody(req(form));
    expect(result.ok && result.fields.photo_id_front).toBeInstanceOf(File);
    expect(result.ok && text(result.fields, 'first_name')).toBe('Ana');
  });

  it('treats an empty body as no fields', async () => {
    expect(await readBody(req(''))).toEqual({ ok: true, fields: {} });
  });

  it('refuses malformed JSON, arrays and nested values', async () => {
    expect((await readBody(req('{', 'application/json'))).ok).toBe(false);
    expect((await readBody(req('[]', 'application/json'))).ok).toBe(false);
    expect(await readBody(req('{"a":{"b":1}}', 'application/json'))).toEqual({
      ok: false,
      error: 'a must be a string',
    });
  });
});
