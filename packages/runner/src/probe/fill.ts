import type { FieldMap } from './types.ts';

/**
 * Made-up values for the SEP-9 fields anchors ask for, good enough for a
 * Testnet anchor's checks and plainly not a real person.
 */
const SAMPLES: Record<string, string> = {
  first_name: 'Ada',
  last_name: 'Probe',
  additional_name: 'Prova',
  email_address: 'probe@example.com',
  mobile_number: '+639171234567',
  birth_date: '1990-01-01',
  birth_place: 'Manila',
  birth_country_code: 'PHL',
  address: '1 Testnet Way, Manila 1000',
  address_country_code: 'PHL',
  state_or_province: 'Metro Manila',
  city: 'Manila',
  postal_code: '1000',
  occupation: 'Software tester',
  employer_name: 'Prova',
  employer_address: '1 Testnet Way, Manila 1000',
  language_code: 'en',
  id_type: 'passport',
  id_country_code: 'PHL',
  id_issue_date: '2020-01-01',
  id_expiration_date: '2030-01-01',
  id_number: 'P1234567A',
  ip_address: '192.0.2.1',
  sex: 'female',
  tax_id: '123-456-789',
  tax_id_name: 'TIN',
  bank_name: 'Prova Test Bank',
  bank_account_number: '000123456789',
  bank_account_type: 'checking',
  bank_number: '000000001',
  bank_branch_number: '001',
  bank_phone_number: '+639171234568',
  clabe_number: '002010077777777771',
  cbu_number: '0110000000000000000001',
  cbu_alias: 'prova.probe',
  mobile_money_number: '+639171234567',
  mobile_money_provider: 'GCash',
  crypto_address: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
  referral_id: 'prova',
};

const DATE = /date/;

/** A value for one field, or null for a file Prova doesn't upload. */
export function sampleFor(name: string, spec: FieldMap[string]): string | null {
  if (spec.type === 'binary') return null;
  if (spec.choices?.length)
    return SAMPLES[name] && spec.choices.includes(SAMPLES[name]) ? SAMPLES[name] : spec.choices[0]!;
  if (SAMPLES[name]) return SAMPLES[name];
  if (spec.type === 'date' || DATE.test(name)) return '1990-01-01';
  if (spec.type === 'number') return '1';
  return 'Prova probe';
}

/** Values for the fields a customer must give, and the ones Prova can't (files). */
export function fill(fields: FieldMap): { values: Record<string, string>; files: string[] } {
  const values: Record<string, string> = {};
  const files: string[] = [];
  for (const [name, spec] of Object.entries(fields)) {
    if (spec.optional) continue;
    const value = sampleFor(name, spec);
    if (value === null) files.push(name);
    else values[name] = value;
  }
  return { values, files };
}

/** The fields an answer still asks for and doesn't call optional. */
export const required = (fields: FieldMap | null | undefined) =>
  Object.entries(fields ?? {})
    .filter(([, s]) => !s.optional)
    .map(([name]) => name);
