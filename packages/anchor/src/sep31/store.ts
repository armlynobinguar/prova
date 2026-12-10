import type { Transaction } from './transaction.ts';

export interface TransactionStore {
  save(tx: Transaction): void;
  get(id: string): Transaction | undefined;
  /** The transaction a payment's ID memo points at. */
  findByMemo(memo: string): Transaction | undefined;
  /** Oldest first. */
  list(): Transaction[];
  clear(): void;
}

/** Transactions in memory, keyed by id and by memo. */
export class MemoryTransactionStore implements TransactionStore {
  private byId = new Map<string, Transaction>();
  private byMemo = new Map<string, string>();

  save(tx: Transaction): void {
    this.byId.set(tx.id, tx);
    this.byMemo.set(tx.stellarMemo, tx.id);
  }

  get(id: string): Transaction | undefined {
    return this.byId.get(id);
  }

  findByMemo(memo: string): Transaction | undefined {
    const id = this.byMemo.get(memo);
    return id === undefined ? undefined : this.byId.get(id);
  }

  list(): Transaction[] {
    return [...this.byId.values()];
  }

  clear(): void {
    this.byId.clear();
    this.byMemo.clear();
  }
}
