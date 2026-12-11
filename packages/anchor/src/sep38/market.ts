import type { AnchorConfig } from '../config.ts';

export interface DeliveryMethod {
  name: string;
  description: string;
}

/** One asset Prova trades, with what SEP-38's GET /info says about it. */
export interface MarketAsset {
  /** Asset Identification Format, e.g. stellar:USDC:G... or iso4217:PHP */
  asset: string;
  /** Decimal places amounts are rounded to. 7 for Stellar assets. */
  decimals: number;
  /** Units of this asset worth 1 USD, as a decimal string. */
  perUsd: string;
  sellDeliveryMethods?: DeliveryMethod[];
  buyDeliveryMethods?: DeliveryMethod[];
  countryCodes?: string[];
}

/**
 * What the mock quote desk trades and charges. Like the KYC rules it is read on
 * every request, so a scenario can move a rate or shorten quote lifetimes
 * between two calls. Firm quotes already issued keep their price.
 */
export interface Market {
  assets: MarketAsset[];
  /** Fee in basis points of the sell amount, charged in the sell asset. */
  feeBps: number;
  /** Seconds from POST /quote to `expires_at`. */
  quoteTtlSeconds: number;
  /**
   * Pairs with no price right now, in either direction, as asset ids. Both assets
   * stay listed, so a client sees the pair it wanted is the one that's missing.
   */
  declinedPairs?: [string, string][];
}

const COUNTRIES: Record<string, string[]> = { USD: ['USA'], PHP: ['PHL'], MXN: ['MEX'] };

const FIAT_IN: DeliveryMethod[] = [
  { name: 'bank_transfer', description: 'Send a bank transfer to the anchor' },
];
const FIAT_OUT: DeliveryMethod[] = [
  { name: 'bank_account', description: 'Deposit into the receiver’s bank account' },
  { name: 'cash_pickup', description: 'Cash pickup at a partner agent' },
];

/** USDC on Stellar against each configured fiat currency. */
export function marketFromConfig(config: AnchorConfig): Market {
  const fiat = Object.entries(config.fiatRates).map(([code, perUsd]): MarketAsset => {
    const asset: MarketAsset = {
      asset: `iso4217:${code}`,
      decimals: 2,
      perUsd,
      sellDeliveryMethods: FIAT_IN.map((m) => ({ ...m })),
      buyDeliveryMethods: FIAT_OUT.map((m) => ({ ...m })),
    };
    const countries = COUNTRIES[code];
    if (countries) asset.countryCodes = [...countries];
    return asset;
  });
  return {
    assets: [{ asset: `stellar:USDC:${config.usdcIssuer}`, decimals: 7, perUsd: '1' }, ...fiat],
    feeBps: config.quoteFeeBps,
    quoteTtlSeconds: config.quoteTtlSeconds,
  };
}

export function findAsset(market: Market, asset: string): MarketAsset | undefined {
  return market.assets.find((a) => a.asset === asset);
}

/** Prova trades Stellar assets against fiat and against each other, never fiat for fiat. */
export function canTrade(sell: MarketAsset, buy: MarketAsset): boolean {
  return sell.asset !== buy.asset && (sell.asset.startsWith('stellar:') || buy.asset.startsWith('stellar:'));
}

/** Whether a scenario has taken the price for this pair away, whichever way round. */
export function isDeclined(market: Market, sell: MarketAsset, buy: MarketAsset): boolean {
  return (market.declinedPairs ?? []).some(
    ([a, b]) => (a === sell.asset && b === buy.asset) || (a === buy.asset && b === sell.asset),
  );
}
