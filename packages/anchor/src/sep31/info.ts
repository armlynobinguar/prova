import type { Market } from '../sep38/market.ts';
import type { Sep31Rules } from './rules.ts';

/**
 * GET /info: what Prova receives and what it needs to know about senders and
 * receivers. Built from the rules on every call, so a scenario that lowers
 * the limit or demands quotes shows up here too.
 */
export function sep31Info(assetCode: string, rules: Sep31Rules, market: Market) {
  return {
    receive: {
      [assetCode]: {
        enabled: true,
        quotes_supported: true,
        quotes_required: rules.quotesRequired,
        min_amount: Number(rules.minAmount),
        max_amount: Number(rules.maxAmount),
        fee_percent: market.feeBps / 100,
        sep12: {
          sender: {
            types: {
              'sep31-sender': { description: 'People sending money: name and email are enough here' },
            },
          },
          receiver: {
            types: { 'sep31-receiver': { description: 'People receiving money into a bank account' } },
          },
        },
      },
    },
  };
}
