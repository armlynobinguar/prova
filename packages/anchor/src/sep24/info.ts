import type { TransferDesk } from '../transfer/desk.ts';

/**
 * SEP-24 GET /info: what can be deposited and withdrawn, with the limits and
 * fee. Built from the rules on every call, so a scenario that disables an
 * asset or narrows the limits shows here too.
 */
export function sep24Info(desk: TransferDesk) {
  const { rules, asset } = desk;
  const entry = (enabled: boolean) => ({
    enabled,
    min_amount: Number(rules.minAmount),
    max_amount: Number(rules.maxAmount),
    fee_fixed: Number(rules.feeFixed),
  });
  return {
    deposit: { [asset.code]: entry(!rules.depositDisabled.includes(asset.code)) },
    withdraw: { [asset.code]: entry(!rules.withdrawDisabled.includes(asset.code)) },
    fee: {
      enabled: false,
      description: `A fixed fee of ${rules.feeFixed} ${asset.code}, shown on each transaction`,
    },
    features: { account_creation: false, claimable_balances: false },
  };
}
