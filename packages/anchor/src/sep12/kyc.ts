import type { BodyFields } from '../body.ts';
import {
  CUSTOMER_TYPES,
  describeFields,
  isSep9Field,
  validateField,
  type FieldSpec,
  type Sep9Field,
} from './fields.ts';
import { outcomeFor, type KycRules } from './rules.ts';
import type { Customer } from './store.ts';

export type CustomerStatus = 'ACCEPTED' | 'PROCESSING' | 'NEEDS_INFO' | 'REJECTED';
export type ProvidedFieldStatus = 'ACCEPTED' | 'PROCESSING' | 'REJECTED' | 'VERIFICATION_REQUIRED';

export interface ProvidedField extends FieldSpec {
  status?: ProvidedFieldStatus;
  error?: string;
}

/** The body of GET /customer, and of PUT /customer/verification. */
export interface CustomerView {
  id?: string;
  status: CustomerStatus;
  fields?: Record<string, FieldSpec>;
  provided_fields?: Record<string, ProvidedField>;
  message?: string;
}

/** The SEP-12 parameters that pick the customer, not KYC data. */
const ADDRESSING = new Set(['id', 'account', 'memo', 'memo_type', 'type', 'transaction_id', 'lang']);
const VERIFICATION = /^(.+)_verification$/;

export type KycResult = { ok: true } | { ok: false; error: string };

/** The fields a customer of this type must provide, under the current rules. */
export function requiredFields(rules: KycRules, type: string): Sep9Field[] {
  const base = CUSTOMER_TYPES[type]?.required ?? [];
  return [...new Set([...base, ...(rules.extraRequired[type] ?? [])])];
}

function typeFor(rules: KycRules, type: string) {
  const required = requiredFields(rules, type);
  // A field the rules demand is required, even if the type lists it as optional.
  const optional = (CUSTOMER_TYPES[type]?.optional ?? []).filter((f) => !required.includes(f));
  return { required, optional };
}

/** Checks every KYC value in a request body. Returns the first problem, or null. */
export function checkFields(body: BodyFields): string | null {
  for (const [name, value] of Object.entries(body)) {
    if (ADDRESSING.has(name) || VERIFICATION.test(name)) continue;
    const error = validateField(name, value);
    if (error) return error;
  }
  return null;
}

/**
 * Stores the KYC fields of a PUT /customer. Validates everything before changing
 * anything, so a refused request leaves the customer as it was. A field in
 * `rules.rejectFields` is rejected the first time it arrives.
 */
export function applyFields(customer: Customer, body: BodyFields, rules: KycRules, now: number): KycResult {
  const entries = Object.entries(body).filter(([name]) => !ADDRESSING.has(name));
  const codes = entries.filter(([name]) => VERIFICATION.test(name));
  const values = entries.filter(([name]) => !VERIFICATION.test(name));

  const invalid = checkFields(body);
  if (invalid) return { ok: false, error: invalid };

  let changed = false;
  for (const [name, value] of values) {
    const stored =
      typeof value === 'string' ? value : { name: value.name, size: value.size, contentType: value.type };
    changed ||= JSON.stringify(customer.fields[name]) !== JSON.stringify(stored);
    customer.fields[name] = stored;
    delete customer.rejected[name];
    const rejection = rules.rejectFields[name];
    if (rejection !== undefined && !customer.rejectedOnce.includes(name)) {
      customer.rejected[name] = rejection;
      customer.rejectedOnce.push(name);
    }
    if (isSep9Field(name) && rules.verifyFields.includes(name) && !customer.unverified.includes(name)) {
      customer.unverified.push(name);
    }
  }

  if (codes.length > 0) {
    const verified = verifyCodes(customer, codes, rules);
    if (!verified.ok) return verified;
  }

  customer.updatedAt = now;
  settle(customer, rules, now, changed);
  return { ok: true };
}

/** Confirms fields with `<field>_verification` codes, as PUT /customer/verification does. */
export function applyVerification(
  customer: Customer,
  body: BodyFields,
  rules: KycRules,
  now: number,
): KycResult {
  const codes = Object.entries(body).filter(([name]) => VERIFICATION.test(name));
  if (codes.length === 0) return { ok: false, error: 'Send at least one <field>_verification value' };
  const verified = verifyCodes(customer, codes, rules);
  if (!verified.ok) return verified;
  customer.updatedAt = now;
  settle(customer, rules, now, false);
  return { ok: true };
}

function verifyCodes(customer: Customer, codes: [string, string | File][], rules: KycRules): KycResult {
  for (const [name, code] of codes) {
    const field = VERIFICATION.exec(name)![1]!;
    if (!customer.unverified.includes(field))
      return { ok: false, error: `${field} does not need verification` };
    if (code !== rules.verificationCode) return { ok: false, error: `${name} is not the right code` };
  }
  for (const [name] of codes) {
    const field = VERIFICATION.exec(name)![1]!;
    customer.unverified = customer.unverified.filter((f) => f !== field);
  }
  return { ok: true };
}

function missingFields(customer: Customer, rules: KycRules): Sep9Field[] {
  return requiredFields(rules, customer.type).filter(
    (f) => !(f in customer.fields) || f in customer.rejected,
  );
}

/** Starts the PROCESSING clock once the customer is complete, and restarts it when data changes. */
function settle(customer: Customer, rules: KycRules, now: number, changed: boolean): void {
  const complete = missingFields(customer, rules).length === 0 && customer.unverified.length === 0;
  if (!complete) customer.completeAt = null;
  else if (customer.completeAt === null || changed) customer.completeAt = now;
}

/** The customer's status right now. Pure: the same customer, rules and time give the same answer. */
export function statusOf(customer: Customer, rules: KycRules, now: number): CustomerStatus {
  if (
    missingFields(customer, rules).length > 0 ||
    customer.unverified.length > 0 ||
    customer.completeAt === null
  ) {
    return 'NEEDS_INFO';
  }
  if (now < customer.completeAt + rules.processingSeconds * 1000) return 'PROCESSING';
  return outcomeFor(rules, customer.account, customer.type).status;
}

/** GET /customer's answer for a customer, or for one Prova has not met yet. */
export function viewCustomer(
  customer: Customer | undefined,
  type: string,
  rules: KycRules,
  now: number,
): CustomerView {
  const spec = typeFor(rules, type);
  const all = [...spec.required, ...spec.optional];
  if (!customer) return { status: 'NEEDS_INFO', fields: describeFields(spec, all) };

  const status = statusOf(customer, rules, now);
  const view: CustomerView = { id: customer.id, status };

  const needed = all.filter((f) => !(f in customer.fields) || f in customer.rejected);
  if (status === 'NEEDS_INFO' && needed.length > 0) view.fields = describeFields(spec, needed);

  const provided = all.filter((f) => f in customer.fields);
  if (provided.length > 0) {
    const described = describeFields(spec, provided);
    const out: Record<string, ProvidedField> = {};
    for (const name of provided) {
      const field: ProvidedField = { ...described[name]! };
      const rejection = customer.rejected[name];
      if (rejection !== undefined) {
        field.status = 'REJECTED';
        field.error = rejection;
      } else if (customer.unverified.includes(name)) field.status = 'VERIFICATION_REQUIRED';
      else if (status === 'ACCEPTED') field.status = 'ACCEPTED';
      else if (status !== 'REJECTED') field.status = 'PROCESSING';
      out[name] = field;
    }
    view.provided_fields = out;
  }

  if (status === 'REJECTED') {
    const outcome = outcomeFor(rules, customer.account, customer.type);
    view.message = outcome.status === 'REJECTED' ? outcome.message : 'Rejected';
  }
  return view;
}
