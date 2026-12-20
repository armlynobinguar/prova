import type { RunSeal } from '@prova/runner/runs';

export interface SealView {
  /** Short, for a chip. */
  label: string;
  tone: 'ok' | 'bad' | 'dim';
  /** A sentence, for a title or an alert. */
  detail: string;
  /** True when the run's verdicts can't be trusted. */
  broken: boolean;
}

/** "G…ABCD": an account short enough for a chip. The whole one goes in the title. */
export const shortAccount = (account: string) => `${account.slice(0, 4)}…${account.slice(-4)}`;

/** What a run's seal means to someone reading it. */
export function sealView(seal: RunSeal | undefined): SealView {
  switch (seal?.state) {
    case 'signed':
      return {
        label: `Signed · ${shortAccount(seal.signer!)}`,
        tone: 'ok',
        detail: `Signed by ${seal.signer}, and unchanged since.${seal.stamp ? ` Stamped on testnet in ledger ${seal.stamp.ledger}.` : ''}`,
        broken: false,
      };
    case 'changed':
      return {
        label: 'Changed after signing',
        tone: 'bad',
        detail: 'This run was edited after it was signed: its verdicts can’t be trusted.',
        broken: true,
      };
    case 'forged':
    case 'malformed':
      return {
        label: 'Signature not valid',
        tone: 'bad',
        detail: `${seal.message}: its verdicts can’t be trusted.`,
        broken: true,
      };
    default:
      return {
        label: 'Unsigned',
        tone: 'dim',
        detail: 'Made before runs were signed, or with --no-sign.',
        broken: false,
      };
  }
}
