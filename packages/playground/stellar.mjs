// Bundles the Stellar library from its source instead of its prebuilt browser file, which carries
// its own copies of the polyfills and can’t be trimmed. Saves about 80 KB on the page an anchor serves.
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const base = createRequire(join(here, 'package.json')).resolve('@stellar/stellar-base');
const xdr = join(dirname(createRequire(base).resolve('@stellar/js-xdr')), '..', 'src', 'index.js');

const PATHS = {
  '@stellar/stellar-base': base,
  '@stellar/js-xdr': xdr,
  // SHA-256 from @noble/hashes, which its signatures use already.
  'sha.js': join(here, 'src', 'sha256.ts'),
};

export const stellarFromSource = {
  name: 'stellar-from-source',
  setup(b) {
    b.onResolve({ filter: /^(@stellar\/stellar-base|@stellar\/js-xdr|sha\.js)$/ }, ({ path }) => ({
      path: PATHS[path],
    }));
  },
};
