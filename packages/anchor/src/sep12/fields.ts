/** How SEP-12 describes one SEP-9 field to the client. */
export interface FieldSpec {
  type: 'string' | 'binary' | 'number' | 'date';
  description: string;
  choices?: string[];
  optional?: boolean;
}

/** The SEP-9 fields Prova asks for. Others are accepted and stored but never required. */
export const SEP9_FIELDS = {
  first_name: { type: 'string', description: 'Given or first name' },
  last_name: { type: 'string', description: 'Family or last name' },
  email_address: { type: 'string', description: 'Email address' },
  mobile_number: { type: 'string', description: 'Mobile phone number in E.164 format, e.g. +639171234567' },
  birth_date: { type: 'date', description: 'Date of birth, YYYY-MM-DD' },
  address: { type: 'string', description: 'Full address, one line' },
  address_country_code: { type: 'string', description: 'Country of residence, ISO 3166-1 alpha-3' },
  id_type: {
    type: 'string',
    description: 'Type of identity document',
    choices: ['passport', 'drivers_license', 'id_card'],
  },
  id_number: { type: 'string', description: 'Identity document number' },
  photo_id_front: { type: 'binary', description: 'Image of the front of the identity document' },
  bank_account_number: { type: 'string', description: 'Bank account number of the receiver' },
  bank_number: { type: 'string', description: 'Routing or bank code of the receiver’s bank' },
} as const satisfies Record<string, FieldSpec>;

export type Sep9Field = keyof typeof SEP9_FIELDS;

/** What a customer type must and may provide. */
export interface CustomerType {
  required: Sep9Field[];
  optional: Sep9Field[];
}

/**
 * The customer types SEP-31 uses. A sender pays, a receiver collects, and the
 * same Stellar account can be both, with a separate status for each.
 */
export const CUSTOMER_TYPES: Record<string, CustomerType> = {
  'sep31-sender': {
    required: ['first_name', 'last_name', 'email_address'],
    optional: ['mobile_number', 'birth_date', 'address'],
  },
  'sep31-receiver': {
    required: ['first_name', 'last_name', 'bank_account_number', 'bank_number'],
    optional: ['mobile_number', 'address_country_code'],
  },
};

/** The type used when a request leaves `type` out. */
export const DEFAULT_CUSTOMER_TYPE = 'sep31-sender';

/** The `fields` object for a set of field names, as GET /customer returns it. */
export function describeFields(type: CustomerType, names: Sep9Field[]): Record<string, FieldSpec> {
  const out: Record<string, FieldSpec> = {};
  for (const name of names) {
    const spec: FieldSpec = { ...SEP9_FIELDS[name] };
    if ('choices' in spec && spec.choices) spec.choices = [...spec.choices];
    if (type.optional.includes(name)) spec.optional = true;
    out[name] = spec;
  }
  return out;
}

export function isSep9Field(name: string): name is Sep9Field {
  return Object.hasOwn(SEP9_FIELDS, name);
}

/** Checks one submitted value. Returns an error message, or null when it is acceptable. */
export function validateField(name: string, value: string | File): string | null {
  if (!isSep9Field(name)) return null;
  const spec: FieldSpec = SEP9_FIELDS[name];
  if (spec.type === 'binary') {
    return typeof value === 'string' ? `${name} must be uploaded as a file (multipart/form-data)` : null;
  }
  if (typeof value !== 'string') return `${name} must be text, not a file`;
  if (value.trim() === '') return `${name} must not be empty`;
  if (spec.choices && !spec.choices.includes(value)) {
    return `${name} must be one of ${spec.choices.join(', ')}`;
  }
  if (spec.type === 'date' && !isIsoDate(value)) return `${name} must be a date as YYYY-MM-DD`;
  if (name === 'email_address' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return 'email_address must be an email address';
  }
  if (name === 'mobile_number' && !/^\+[1-9]\d{6,14}$/.test(value)) {
    return 'mobile_number must be in E.164 format, e.g. +639171234567';
  }
  if (name === 'address_country_code' && !/^[A-Z]{3}$/.test(value)) {
    return 'address_country_code must be an ISO 3166-1 alpha-3 code, e.g. PHL';
  }
  return null;
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}
