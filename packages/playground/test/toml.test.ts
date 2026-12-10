import { describe, expect, it } from 'vitest';
import { anchorInfo, pathOf, readTomlTop } from '../src/flow/toml.ts';

const TOML = `# Prova mock anchor.
NETWORK_PASSPHRASE="Test SDF Network ; September 2015"
SIGNING_KEY="GABC"
WEB_AUTH_ENDPOINT="https://a.test/auth"
KYC_SERVER="https://a.test/sep12"
ANCHOR_QUOTE_SERVER="https://a.test/sep38"
DIRECT_PAYMENT_SERVER="https://a.test/sep31" # SEP-31

[DOCUMENTATION]
ORG_NAME="Prova"
`;

describe('stellar.toml', () => {
  it('reads top-level keys and stops at the first table', () => {
    const top = readTomlTop(TOML);
    expect(top.SIGNING_KEY).toBe('GABC');
    expect(top.DIRECT_PAYMENT_SERVER).toBe('https://a.test/sep31');
    expect(top.ORG_NAME).toBeUndefined();
  });

  it('collects the endpoints the walkthrough needs', () => {
    const r = anchorInfo(TOML);
    expect(r).toEqual({
      ok: true,
      info: {
        networkPassphrase: 'Test SDF Network ; September 2015',
        signingKey: 'GABC',
        webAuthEndpoint: 'https://a.test/auth',
        kycServer: 'https://a.test/sep12',
        quoteServer: 'https://a.test/sep38',
        directPaymentServer: 'https://a.test/sep31',
      },
    });
  });

  it('names what is missing', () => {
    expect(anchorInfo('SIGNING_KEY="G"')).toMatchObject({
      ok: false,
      missing: expect.arrayContaining(['KYC_SERVER', 'DIRECT_PAYMENT_SERVER']),
    });
  });

  it('turns endpoint URLs into paths', () => {
    expect(pathOf('https://a.test/sep31/')).toBe('/sep31');
    expect(pathOf('/auth')).toBe('/auth');
  });
});
