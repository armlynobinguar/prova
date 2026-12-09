import { randomUUID } from 'node:crypto';

/** What Prova keeps of an uploaded file. The bytes are dropped: it is a mock. */
export interface StoredFile {
  name: string;
  size: number;
  contentType: string;
}

/** One SEP-12 customer: an account, an optional memo, and a type. */
export interface Customer {
  id: string;
  /** Classic account (G...). Muxed customers are stored under their base account and ID. */
  account: string;
  memo: string | null;
  type: string;
  fields: Record<string, string | StoredFile>;
  /** Fields whose current value was rejected, with the reason. */
  rejected: Record<string, string>;
  /** Fields that have been rejected once already, so the next value is accepted. */
  rejectedOnce: string[];
  /** Fields waiting for `<field>_verification`. */
  unverified: string[];
  /** When the customer first had everything required, in ms. Starts the PROCESSING clock. */
  completeAt: number | null;
  callbackUrl: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface CustomerStore {
  get(id: string): Customer | undefined;
  find(account: string, memo: string | null, type: string): Customer | undefined;
  create(who: { account: string; memo: string | null; type: string }, now: number): Customer;
  /** Every customer, oldest first. */
  list(): Customer[];
  /** Deletes every type stored for the account and memo. Returns how many were deleted. */
  delete(account: string, memo: string | null): number;
  clear(): void;
}

const key = (account: string, memo: string | null, type: string) => `${account}|${memo ?? ''}|${type}`;

/** Customers in memory, keyed by id and by account, memo and type. */
export class MemoryCustomerStore implements CustomerStore {
  private byId = new Map<string, Customer>();
  private byKey = new Map<string, string>();

  get(id: string): Customer | undefined {
    return this.byId.get(id);
  }

  find(account: string, memo: string | null, type: string): Customer | undefined {
    const id = this.byKey.get(key(account, memo, type));
    return id === undefined ? undefined : this.byId.get(id);
  }

  create(who: { account: string; memo: string | null; type: string }, now: number): Customer {
    const existing = this.find(who.account, who.memo, who.type);
    if (existing) return existing;
    const customer: Customer = {
      id: randomUUID(),
      ...who,
      fields: {},
      rejected: {},
      rejectedOnce: [],
      unverified: [],
      completeAt: null,
      callbackUrl: null,
      createdAt: now,
      updatedAt: now,
    };
    this.byId.set(customer.id, customer);
    this.byKey.set(key(who.account, who.memo, who.type), customer.id);
    return customer;
  }

  list(): Customer[] {
    return [...this.byId.values()];
  }

  delete(account: string, memo: string | null): number {
    let deleted = 0;
    for (const customer of this.byId.values()) {
      if (customer.account !== account || customer.memo !== memo) continue;
      this.byId.delete(customer.id);
      this.byKey.delete(key(customer.account, customer.memo, customer.type));
      deleted++;
    }
    return deleted;
  }

  clear(): void {
    this.byId.clear();
    this.byKey.clear();
  }
}
