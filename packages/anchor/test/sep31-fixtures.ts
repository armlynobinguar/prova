import { Keypair } from '@stellar/stellar-sdk';
import type { Transaction } from '../src/sep31/transaction.ts';

const USDC = 'stellar:USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';

/** A pending_sender transaction for 100 USDC, for unit tests that don't go through HTTP. */
export function makeTransaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 'tx-1',
    sub: Keypair.random().publicKey(),
    status: 'pending_sender',
    message: null,
    amountIn: '100',
    amountInAsset: USDC,
    amountOut: '99.5',
    amountOutAsset: USDC,
    fee: { total: '0.5', asset: USDC },
    quoteId: null,
    quoteExpiresAt: null,
    senderId: 'sender-1',
    receiverId: 'receiver-1',
    stellarAccountId: Keypair.random().publicKey(),
    stellarMemoType: 'id',
    stellarMemo: '42',
    refundMemo: null,
    refundMemoType: null,
    stellarTransactionId: null,
    externalTransactionId: null,
    callbackUrl: null,
    createdAt: 1_000,
    updatedAt: 1_000,
    receivedAt: null,
    completedAt: null,
    history: [{ status: 'pending_sender', at: 1_000 }],
    ...overrides,
  };
}
