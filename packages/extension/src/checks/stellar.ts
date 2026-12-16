import {
  FeeBumpTransaction,
  Keypair,
  MuxedAccount,
  StrKey,
  TransactionBuilder,
  type Transaction,
} from '@stellar/stellar-base';

/** A signed SEP-10 challenge, taken apart. */
export interface Challenge {
  /** The transaction hash on the given network: what the anchor and the client sign. */
  hash: string;
  source: string;
  /** The account logging in. */
  client: string | null;
  signedByAnchor: boolean;
  signedByClient: boolean;
  /** Seconds since epoch, or null when the challenge has no time bounds. */
  expiresAt: number | null;
}

function signedBy(tx: Transaction, account: string | null): boolean {
  if (!account) return false;
  const key = account.startsWith('M')
    ? MuxedAccount.fromAddress(account, '0').baseAccount().accountId()
    : account;
  if (!StrKey.isValidEd25519PublicKey(key)) return false;
  const pair = Keypair.fromPublicKey(key);
  const hash = tx.hash();
  return tx.signatures.some((s) => s.hint().equals(pair.signatureHint()) && pair.verify(hash, s.signature()));
}

/** Reads a challenge as the given network sees it, or null when it isn't a transaction. */
export function readChallenge(xdr: string, passphrase: string, signingKey: string | null): Challenge | null {
  try {
    const tx = TransactionBuilder.fromXDR(xdr, passphrase);
    if (tx instanceof FeeBumpTransaction) return null;
    const client = tx.operations[0]?.source ?? null;
    const maxTime = Number(tx.timeBounds?.maxTime ?? 0);
    return {
      hash: tx.hash().toString('hex'),
      source: tx.source,
      client,
      signedByAnchor: signedBy(tx, signingKey ?? tx.source),
      signedByClient: signedBy(tx, client),
      expiresAt: maxTime > 0 ? maxTime : null,
    };
  } catch {
    return null;
  }
}

/** A payment the app sent: from a transaction submitted to Horizon, or simulated through Prova. */
export interface Payment {
  to: string;
  amount: string;
  memo: string | null;
  memoType: string;
}

// SEP-31 gives hash memos as base64.
const memoText = (value: string | Uint8Array) =>
  typeof value === 'string' ? value : btoa(String.fromCharCode(...value));

/** The first payment in a transaction's XDR. Its contents don't depend on the network. */
export function readPayment(xdr: string, passphrase: string): Payment | null {
  try {
    const parsed = TransactionBuilder.fromXDR(xdr, passphrase);
    const tx = parsed instanceof FeeBumpTransaction ? parsed.innerTransaction : parsed;
    const { type, value } = tx.memo;
    const memo = value == null ? null : type === 'text' ? value.toString() : memoText(value);
    for (const op of tx.operations) {
      const found = { memo, memoType: type };
      if (op.type === 'payment' || op.type === 'pathPaymentStrictSend')
        return { to: op.destination, amount: op.type === 'payment' ? op.amount : op.destMin, ...found };
      if (op.type === 'pathPaymentStrictReceive')
        return { to: op.destination, amount: op.destAmount, ...found };
    }
    return null;
  } catch {
    return null;
  }
}

/** Whether this is an account an anchor can log in: G… or M…, or a C… contract (SEP-45). */
export function isAccount(value: string): boolean {
  return (
    StrKey.isValidEd25519PublicKey(value) ||
    StrKey.isValidMed25519PublicKey(value) ||
    StrKey.isValidContract(value)
  );
}
