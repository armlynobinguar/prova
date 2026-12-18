// A testnet Horizon that takes every stamp, for the dashboard's browser tests: no network, no XDR.
//   node fake-horizon.mjs <port>
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';

const port = Number(process.argv[2] ?? 8097);
let ledger = 5000;

createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (url.pathname.startsWith('/friendbot')) return send(200, {});
    if (url.pathname.startsWith('/accounts/')) return send(200, { sequence: '1' });
    if (url.pathname === '/transactions' && req.method === 'POST') {
      ledger += 1;
      const hash = createHash('sha256').update(Buffer.concat(chunks)).digest('hex');
      return send(200, { hash, ledger });
    }
    if (url.pathname === '/health') return send(200, { ok: true });
    send(404, {});
  });
}).listen(port, '127.0.0.1');
