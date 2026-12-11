import { describe, expect, it } from 'vitest';
import { applyFields, applyVerification, statusOf, viewCustomer } from '../src/sep12/kyc.ts';
import { defaultKycRules, kycRulesFromConfig } from '../src/sep12/rules.ts';
import { MemoryCustomerStore } from '../src/sep12/store.ts';
import { testConfig } from './helpers.ts';

const sender = { first_name: 'Ana', last_name: 'Cruz', email_address: 'ana@example.com' };

function customer(type = 'sep31-sender', account = 'GA') {
  return new MemoryCustomerStore().create({ account, memo: null, type }, 0);
}

describe('KYC status flow', () => {
  it('asks a new customer for every field of its type', () => {
    const view = viewCustomer(undefined, 'sep31-receiver', defaultKycRules(), 0);
    expect(view.status).toBe('NEEDS_INFO');
    expect(Object.keys(view.fields!)).toEqual([
      'first_name',
      'last_name',
      'bank_account_number',
      'bank_number',
      'mobile_number',
      'address_country_code',
    ]);
    expect(view.fields!.mobile_number?.optional).toBe(true);
  });

  it('stays NEEDS_INFO with only some fields, listing what is still needed', () => {
    const rules = defaultKycRules();
    const c = customer();
    applyFields(c, { first_name: 'Ana' }, rules, 0);
    const view = viewCustomer(c, c.type, rules, 0);
    expect(view.status).toBe('NEEDS_INFO');
    expect(view.fields).toHaveProperty('last_name');
    expect(view.fields).not.toHaveProperty('first_name');
    expect(view.provided_fields?.first_name?.status).toBe('PROCESSING');
  });

  it('accepts at once when processing takes no time', () => {
    const rules = defaultKycRules();
    const c = customer();
    applyFields(c, sender, rules, 0);
    const view = viewCustomer(c, c.type, rules, 0);
    expect(view.status).toBe('ACCEPTED');
    expect(view.fields).toBeUndefined();
    expect(view.provided_fields?.email_address?.status).toBe('ACCEPTED');
  });

  it('goes NEEDS_INFO → PROCESSING → ACCEPTED on the clock', () => {
    const rules = defaultKycRules({ processingSeconds: 30 });
    const c = customer();
    expect(statusOf(c, rules, 0)).toBe('NEEDS_INFO');
    applyFields(c, sender, rules, 1_000);
    expect(statusOf(c, rules, 1_000)).toBe('PROCESSING');
    expect(statusOf(c, rules, 30_999)).toBe('PROCESSING');
    expect(statusOf(c, rules, 31_000)).toBe('ACCEPTED');
  });

  it('goes PROCESSING → REJECTED with the configured message', () => {
    const rules = defaultKycRules({
      processingSeconds: 10,
      outcome: { status: 'REJECTED', message: 'Sanctions screening failed' },
    });
    const c = customer();
    applyFields(c, sender, rules, 0);
    expect(statusOf(c, rules, 5_000)).toBe('PROCESSING');
    const view = viewCustomer(c, c.type, rules, 10_000);
    expect(view).toMatchObject({ status: 'REJECTED', message: 'Sanctions screening failed' });
    expect(view.provided_fields?.first_name?.status).toBeUndefined();
  });

  it('decides per account first, then per type, then the default', () => {
    const rules = defaultKycRules({
      outcomeByType: { 'sep31-receiver': { status: 'REJECTED', message: 'Receiver bank not supported' } },
      outcomeByAccount: { GB: { status: 'REJECTED', message: 'Blocked account' } },
    });
    const ok = customer();
    applyFields(ok, sender, rules, 0);
    const blocked = customer('sep31-sender', 'GB');
    applyFields(blocked, sender, rules, 0);
    const receiver = customer('sep31-receiver');
    applyFields(
      receiver,
      { first_name: 'B', last_name: 'C', bank_account_number: '1', bank_number: '2' },
      rules,
      0,
    );
    expect(statusOf(ok, rules, 0)).toBe('ACCEPTED');
    expect(viewCustomer(blocked, blocked.type, rules, 0).message).toBe('Blocked account');
    expect(viewCustomer(receiver, receiver.type, rules, 0).message).toBe('Receiver bank not supported');
  });

  it('restarts processing when the customer changes a value', () => {
    const rules = defaultKycRules({ processingSeconds: 10 });
    const c = customer();
    applyFields(c, sender, rules, 0);
    applyFields(c, { last_name: 'Reyes' }, rules, 8_000);
    expect(statusOf(c, rules, 12_000)).toBe('PROCESSING');
    expect(statusOf(c, rules, 18_000)).toBe('ACCEPTED');
  });

  it('keeps the clock when the same values are sent again', () => {
    const rules = defaultKycRules({ processingSeconds: 10 });
    const c = customer();
    applyFields(c, sender, rules, 0);
    applyFields(c, sender, rules, 8_000);
    expect(statusOf(c, rules, 10_000)).toBe('ACCEPTED');
  });

  it('demands extra fields per type', () => {
    const rules = defaultKycRules({ extraRequired: { 'sep31-sender': ['id_type', 'id_number'] } });
    const c = customer();
    applyFields(c, sender, rules, 0);
    const view = viewCustomer(c, c.type, rules, 0);
    expect(view.status).toBe('NEEDS_INFO');
    expect(Object.keys(view.fields!)).toEqual(expect.arrayContaining(['id_type', 'id_number']));
  });

  it('marks a demanded field required even when the type lists it as optional', () => {
    const rules = defaultKycRules({ extraRequired: { 'sep31-sender': ['birth_date'] } });
    const c = customer();
    applyFields(c, sender, rules, 0);
    const view = viewCustomer(c, c.type, rules, 0);
    expect(view.fields!.birth_date!.optional).toBeUndefined();
    expect(view.fields!.mobile_number!.optional).toBe(true);
  });
});

describe('field rejections', () => {
  it('rejects a field once, then accepts a new value', () => {
    const rules = defaultKycRules({ rejectFields: { last_name: 'Does not match the ID document' } });
    const c = customer();
    applyFields(c, sender, rules, 0);
    const view = viewCustomer(c, c.type, rules, 0);
    expect(view.status).toBe('NEEDS_INFO');
    expect(view.fields).toHaveProperty('last_name');
    expect(view.provided_fields?.last_name).toMatchObject({
      status: 'REJECTED',
      error: 'Does not match the ID document',
    });
    applyFields(c, { last_name: 'Cruz-Reyes' }, rules, 1_000);
    expect(statusOf(c, rules, 1_000)).toBe('ACCEPTED');
  });
});

describe('verification', () => {
  const rules = defaultKycRules({ verifyFields: ['mobile_number'] });

  it('holds the customer at NEEDS_INFO until the field is confirmed', () => {
    const c = customer();
    applyFields(c, { ...sender, mobile_number: '+639171234567' }, rules, 0);
    const view = viewCustomer(c, c.type, rules, 0);
    expect(view.status).toBe('NEEDS_INFO');
    expect(view.provided_fields?.mobile_number?.status).toBe('VERIFICATION_REQUIRED');
    expect(applyVerification(c, { mobile_number_verification: '123456' }, rules, 1)).toEqual({ ok: true });
    expect(statusOf(c, rules, 1)).toBe('ACCEPTED');
  });

  it('takes the code in PUT /customer too', () => {
    const c = customer();
    applyFields(
      c,
      { ...sender, mobile_number: '+639171234567', mobile_number_verification: '123456' },
      rules,
      0,
    );
    expect(statusOf(c, rules, 0)).toBe('ACCEPTED');
  });

  it('refuses a wrong code, a field that needs none, and an empty request', () => {
    const c = customer();
    applyFields(c, { ...sender, mobile_number: '+639171234567' }, rules, 0);
    expect(applyVerification(c, { mobile_number_verification: '000000' }, rules, 1)).toMatchObject({
      ok: false,
    });
    expect(applyVerification(c, { email_address_verification: '123456' }, rules, 1)).toEqual({
      ok: false,
      error: 'email_address does not need verification',
    });
    expect(applyVerification(c, {}, rules, 1).ok).toBe(false);
    expect(statusOf(c, rules, 1)).toBe('NEEDS_INFO');
  });
});

describe('applyFields', () => {
  it('refuses the whole request when one value is bad', () => {
    const rules = defaultKycRules();
    const c = customer();
    const result = applyFields(c, { first_name: 'Ana', email_address: 'nope' }, rules, 0);
    expect(result).toEqual({ ok: false, error: 'email_address must be an email address' });
    expect(c.fields).toEqual({});
  });

  it('keeps file metadata, not bytes, and ignores addressing parameters', () => {
    const rules = defaultKycRules();
    const c = customer();
    applyFields(
      c,
      {
        id: c.id,
        type: 'sep31-sender',
        photo_id_front: new File(['jpeg'], 'id.jpg', { type: 'image/jpeg' }),
      },
      rules,
      0,
    );
    expect(c.fields).toEqual({ photo_id_front: { name: 'id.jpg', size: 4, contentType: 'image/jpeg' } });
  });
});

describe('kycRulesFromConfig', () => {
  it('turns PROVA_KYC_* settings into rules', () => {
    const rules = kycRulesFromConfig(
      testConfig({ PROVA_KYC_PROCESSING_SECONDS: '5', PROVA_KYC_OUTCOME: 'REJECTED' }),
    );
    expect(rules.processingSeconds).toBe(5);
    expect(rules.outcome.status).toBe('REJECTED');
  });
});
