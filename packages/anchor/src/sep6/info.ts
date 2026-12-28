import type { TransferDesk } from '../transfer/desk.ts';

/**
 * SEP-6 GET /info: what can be deposited and withdrawn, how, and that every
 * endpoint needs SEP-10. Built from the rules on every call.
 */
export function sep6Info(desk: TransferDesk) {
  const { rules, asset } = desk;
  const entry = (enabled: boolean) => ({
    enabled,
    authentication_required: true,
    min_amount: Number(rules.minAmount),
    max_amount: Number(rules.maxAmount),
    fee_fixed: Number(rules.feeFixed),
    funding_methods: ['bank_account'],
  });
  return {
    deposit: { [asset.code]: entry(!rules.depositDisabled.includes(asset.code)) },
    withdraw: {
      [asset.code]: {
        ...entry(!rules.withdrawDisabled.includes(asset.code)),
        types: { bank_account: { fields: {} } },
      },
    },
    fee: {
      enabled: false,
      description: `A fixed fee of ${rules.feeFixed} ${asset.code}, shown on each transaction`,
    },
    transactions: { enabled: true, authentication_required: true },
    transaction: { enabled: true, authentication_required: true },
    features: { account_creation: false, claimable_balances: false },
  };
}
