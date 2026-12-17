import { Buffer } from 'buffer';
import { sha256 as noble } from '@noble/hashes/sha2';

/** The part of sha.js that stellar-base uses, over the SHA-256 it already ships for signatures. */
export class sha256 {
  private readonly hash = noble.create();

  update(data: string | Uint8Array): this {
    this.hash.update(typeof data === 'string' ? Buffer.from(data, 'utf8') : data);
    return this;
  }

  digest(): Buffer {
    return Buffer.from(this.hash.digest());
  }
}
