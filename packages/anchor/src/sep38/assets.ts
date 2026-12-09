import { StrKey } from '@stellar/stellar-sdk';

/** An asset in SEP-38's Asset Identification Format. */
export type AssetId =
  | { scheme: 'stellar'; code: string; issuer: string | null; id: string }
  | { scheme: 'iso4217'; code: string; id: string };

/**
 * Parses `stellar:CODE:ISSUER`, `stellar:native` or `iso4217:USD`. Returns an
 * error message instead of throwing, as it reads client input.
 */
export function parseAsset(value: string): { ok: true; asset: AssetId } | { ok: false; error: string } {
  const [scheme, code = '', issuer, ...rest] = value.split(':');
  if (scheme === 'stellar') {
    if (code === 'native' && issuer === undefined) {
      return { ok: true, asset: { scheme, code, issuer: null, id: value } };
    }
    if (
      !/^[A-Za-z0-9]{1,12}$/.test(code) ||
      rest.length > 0 ||
      !issuer ||
      !StrKey.isValidEd25519PublicKey(issuer)
    ) {
      return { ok: false, error: `${value} is not a Stellar asset: use stellar:CODE:ISSUER` };
    }
    return { ok: true, asset: { scheme, code, issuer, id: value } };
  }
  if (scheme === 'iso4217') {
    if (!/^[A-Z]{3}$/.test(code) || issuer !== undefined) {
      return { ok: false, error: `${value} is not a fiat currency: use iso4217:XXX` };
    }
    return { ok: true, asset: { scheme, code, id: value } };
  }
  return { ok: false, error: `${value} is not a SEP-38 asset: use stellar:CODE:ISSUER or iso4217:XXX` };
}
