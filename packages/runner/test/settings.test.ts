import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkSettings, SETTINGS } from '../src/setup/settings.ts';
import { SettingsError, SettingsStore } from '../src/setup/settings-store.ts';

describe('checkSettings', () => {
  it('keeps only what differs from the default', () => {
    expect(
      checkSettings({ PROVA_JWT_TTL_SECONDS: '60', PROVA_KYC_OUTCOME: 'ACCEPTED', PROVA_QUOTE_FEE_BPS: '' }),
    ).toEqual({ ok: true, settings: { PROVA_JWT_TTL_SECONDS: '60' } });
  });

  it('takes numbers as well as text', () => {
    expect(checkSettings({ PROVA_DELIVERY_SECONDS: 30 })).toEqual({
      ok: true,
      settings: { PROVA_DELIVERY_SECONDS: '30' },
    });
  });

  it('says every problem at once, as the anchor would', () => {
    const check = checkSettings({
      PROVA_JWT_TTL_SECONDS: '-1',
      PROVA_KYC_OUTCOME: 'MAYBE',
      PROVA_SIGNING_SECRET: 'S...',
      PROVA_SEP31_MIN_AMOUNT: '500',
      PROVA_SEP31_MAX_AMOUNT: '100',
    });
    expect(check.ok).toBe(false);
    if (check.ok) return;
    expect(check.problems).toHaveLength(4);
    expect(check.problems.join('\n')).toMatch(/PROVA_SIGNING_SECRET isn’t a setting/);
    expect(check.problems.join('\n')).toMatch(/PROVA_KYC_OUTCOME must be one of ACCEPTED, REJECTED/);
    expect(check.problems.join('\n')).toMatch(/PROVA_JWT_TTL_SECONDS must be a positive whole number/);
    expect(check.problems.join('\n')).toMatch(/above PROVA_SEP31_MAX_AMOUNT/);
  });

  it('refuses anything but an object', () => {
    expect(checkSettings([]).ok).toBe(false);
    expect(checkSettings('x').ok).toBe(false);
  });

  it('has defaults the anchor accepts', () => {
    const all = Object.fromEntries(SETTINGS.map((s) => [s.key, s.default]));
    expect(checkSettings(all)).toEqual({ ok: true, settings: {} });
  });
});

describe('SettingsStore', () => {
  const dir = () => mkdtempSync(join(tmpdir(), 'prova-settings-'));

  it('reads nothing before anything is saved', async () => {
    expect(await new SettingsStore(dir()).read()).toEqual({});
  });

  it('saves checked settings and reads them back', async () => {
    const store = new SettingsStore(dir());
    await store.write({ PROVA_QUOTE_TTL_SECONDS: '30' });
    expect(await store.read()).toEqual({ PROVA_QUOTE_TTL_SECONDS: '30' });
    expect(JSON.parse(readFileSync(store.file, 'utf8'))).toEqual({ PROVA_QUOTE_TTL_SECONDS: '30' });
  });

  it('refuses to save settings that don’t hold', async () => {
    await expect(new SettingsStore(dir()).write({ PROVA_QUOTE_TTL_SECONDS: '0' })).rejects.toBeInstanceOf(
      SettingsError,
    );
  });

  it('says so when the file was broken by hand', async () => {
    const store = new SettingsStore(dir());
    writeFileSync(store.file, '{"PROVA_KYC_OUTCOME":"MAYBE"}');
    await expect(store.read()).rejects.toThrow(/settings.json: PROVA_KYC_OUTCOME/);
  });
});
