import { describe, expect, it } from 'vitest';
import { CUSTOMER_TYPES, describeFields, validateField } from '../src/sep12/fields.ts';

describe('SEP-9 field validation', () => {
  it('accepts well-formed values', () => {
    expect(validateField('first_name', 'Ana')).toBeNull();
    expect(validateField('email_address', 'ana@example.com')).toBeNull();
    expect(validateField('mobile_number', '+639171234567')).toBeNull();
    expect(validateField('birth_date', '1990-02-28')).toBeNull();
    expect(validateField('id_type', 'passport')).toBeNull();
    expect(validateField('photo_id_front', new File(['x'], 'id.jpg'))).toBeNull();
  });

  it('refuses malformed values with the field name in the message', () => {
    expect(validateField('email_address', 'ana')).toContain('email_address');
    expect(validateField('mobile_number', '0917 123 4567')).toContain('E.164');
    expect(validateField('birth_date', '1990-02-30')).toContain('YYYY-MM-DD');
    expect(validateField('id_type', 'library_card')).toContain('passport');
    expect(validateField('address_country_code', 'PH')).toContain('alpha-3');
    expect(validateField('first_name', '  ')).toContain('empty');
  });

  it('wants files for binary fields and text for the rest', () => {
    expect(validateField('photo_id_front', 'base64...')).toContain('multipart');
    expect(validateField('first_name', new File(['x'], 'a.txt'))).toContain('not a file');
  });

  it('lets unknown fields through', () => {
    expect(validateField('favourite_colour', 'teal')).toBeNull();
  });
});

describe('describeFields', () => {
  it('marks optional fields and copies choices', () => {
    const sender = CUSTOMER_TYPES['sep31-sender']!;
    const fields = describeFields(sender, ['first_name', 'mobile_number']);
    expect(fields.first_name).toEqual({ type: 'string', description: 'Given or first name' });
    expect(fields.mobile_number?.optional).toBe(true);
  });
});
