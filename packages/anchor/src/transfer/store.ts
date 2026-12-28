import type { Transfer } from './transaction.ts';

export interface TransferStore {
  save(tx: Transfer): void;
  get(id: string): Transfer | undefined;
  /** The withdrawal a payment's ID memo points at. */
  findByMemo(memo: string): Transfer | undefined;
  /** The SEP-24 transaction an interactive URL's token opens. */
  findByToken(token: string): Transfer | undefined;
  /** Oldest first. */
  list(): Transfer[];
  clear(): void;
}

/** Transfers in memory. Memos and tokens are looked up on the transfers themselves, as both are set late. */
export class MemoryTransferStore implements TransferStore {
  private byId = new Map<string, Transfer>();

  save(tx: Transfer): void {
    this.byId.set(tx.id, tx);
  }

  get(id: string): Transfer | undefined {
    return this.byId.get(id);
  }

  findByMemo(memo: string): Transfer | undefined {
    return this.list().find((tx) => tx.withdrawMemo === memo);
  }

  findByToken(token: string): Transfer | undefined {
    return this.list().find((tx) => tx.interactiveToken === token);
  }

  list(): Transfer[] {
    return [...this.byId.values()];
  }

  clear(): void {
    this.byId.clear();
  }
}
