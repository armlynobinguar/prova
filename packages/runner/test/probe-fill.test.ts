import { describe, expect, it } from 'vitest';
import { fill, required, sampleFor } from '../src/probe/fill.ts';

describe('fill', () => {
  it('gives every required text field a value and names the files it can’t give', () => {
    const { values, files } = fill({
      first_name: { type: 'string' },
      email_address: { type: 'string' },
      photo_id_front: { type: 'binary' },
      mobile_number: { type: 'string', optional: true },
    });
    expect(values).toEqual({ first_name: 'Ada', email_address: 'probe@example.com' });
    expect(files).toEqual(['photo_id_front']);
  });

  it('picks from the choices offered, and guesses dates and numbers', () => {
    expect(sampleFor('id_type', { choices: ['drivers_license', 'passport'] })).toBe('passport');
    expect(sampleFor('id_type', { choices: ['national_id'] })).toBe('national_id');
    expect(sampleFor('custom_date_of_move', { type: 'string' })).toBe('1990-01-01');
    expect(sampleFor('custom_count', { type: 'number' })).toBe('1');
    expect(sampleFor('custom_text', {})).toBe('Prova probe');
  });

  it('lists what is still required', () => {
    expect(required({ a: {}, b: { optional: true }, c: { optional: false } })).toEqual(['a', 'c']);
    expect(required(null)).toEqual([]);
  });
});
