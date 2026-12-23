import type { Transfer } from '../transfer/transaction.ts';

/** Which screen of the interactive flow a page is. Wallets and tests read it from `data-step`. */
export type PageStep = 'details' | 'more-info' | 'done' | 'link-expired' | 'expired' | 'unknown';

/** Fields the first screen always asks for, after the amount. */
export const PAGE_FIELDS = ['first_name', 'last_name', 'email_address'] as const;

const LABELS: Record<string, string> = {
  amount: 'Amount',
  first_name: 'First name',
  last_name: 'Last name',
  email_address: 'Email',
  birth_date: 'Date of birth (YYYY-MM-DD)',
  address: 'Address',
  id_number: 'ID number',
  mobile_number: 'Mobile number',
};

const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!,
  );

const label = (name: string) => LABELS[name] ?? name.replace(/_/g, ' ');

function shell(step: PageStep, title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · Prova</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; background: #0f1012; color: #f2f2f0; margin: 0; }
  main { max-width: 26rem; margin: 3rem auto; padding: 0 1.25rem; }
  h1 { font-size: 1.4rem; margin: 0 0 .5rem; }
  p { color: #c9c9c4; }
  label { display: block; margin: 1rem 0 .25rem; font-size: .9rem; }
  input { width: 100%; box-sizing: border-box; padding: .6rem .7rem; border-radius: 6px; border: 1px solid #3a3b3f; background: #18191c; color: inherit; font: inherit; }
  button { margin-top: 1.5rem; padding: .7rem 1.2rem; border: 0; border-radius: 6px; background: #d7ff3a; color: #111; font: inherit; font-weight: 600; cursor: pointer; }
  .error { color: #ff6a4d; }
  code { background: #18191c; padding: .1rem .3rem; border-radius: 4px; }
  small { color: #8a8a85; }
</style>
</head>
<body>
<main data-step="${step}">
<h1>${escape(title)}</h1>
${body}
<p><small>Prova mock anchor. Test networks only: no real money moves.</small></p>
</main>
</body>
</html>
`;
}

function input(name: string, value: string | undefined): string {
  const type = name === 'email_address' ? 'email' : 'text';
  const mode = name === 'amount' ? ' inputmode="decimal"' : '';
  return `<label for="${name}">${escape(label(name))}</label>
<input id="${name}" name="${name}" type="${type}"${mode} value="${escape(value ?? '')}" required>`;
}

function form(
  tx: Transfer,
  token: string,
  fields: readonly string[],
  note: string,
  error: string | null,
): string {
  const verb = tx.kind === 'deposit' ? 'Deposit' : 'Withdraw';
  return `<p>${escape(note)}</p>
${error ? `<p class="error" role="alert">${escape(error)}</p>` : ''}
<form method="post" action="interactive">
<input type="hidden" name="token" value="${escape(token)}">
${fields.map((f) => input(f, f === 'amount' ? (tx.answers.amount ?? tx.amountIn ?? undefined) : tx.answers[f])).join('\n')}
<button type="submit">${verb} ${escape(tx.assetCode)}</button>
</form>`;
}

/** The first screen: how much, and who the user is. */
export function detailsPage(
  tx: Transfer,
  token: string,
  limits: string,
  error: string | null = null,
): string {
  const what = tx.kind === 'deposit' ? `Deposit ${tx.assetCode}` : `Withdraw ${tx.assetCode}`;
  return shell(
    'details',
    what,
    form(tx, token, ['amount', ...PAGE_FIELDS], `Amounts from ${limits}.`, error),
  );
}

/** The second screen, when the anchor wants more than a name and an email. */
export function moreInfoPage(
  tx: Transfer,
  token: string,
  fields: readonly string[],
  error: string | null = null,
): string {
  return shell(
    'more-info',
    'One more thing',
    form(
      tx,
      token,
      fields,
      `Before this ${tx.kind} can go ahead, we need: ${fields.map(label).join(', ')}.`,
      error,
    ),
  );
}

/** Done: the transfer waits for the user's funds. Says where to send them. */
export function donePage(tx: Transfer): string {
  const how =
    tx.kind === 'withdrawal'
      ? `Send <code>${escape(tx.amountIn ?? '')}</code> ${escape(tx.assetCode)} to <code>${escape(tx.withdrawAnchorAccount ?? '')}</code> with ID memo <code>${escape(tx.withdrawMemo ?? '')}</code>. Your wallet can do this for you.`
      : `Send ${escape(tx.amountIn ?? '')} USD by bank transfer. Prova pretends it arrived, then sends ${escape(tx.amountOut ?? '')} ${escape(tx.assetCode)} to your Stellar account.`;
  return shell(
    'done',
    'All set',
    `<p>${how}</p>
<p>You can close this window. Transaction <code>${escape(tx.id)}</code>.</p>
<script>
  if (window.opener) window.opener.postMessage({ transaction: { id: ${JSON.stringify(tx.id)}, status: ${JSON.stringify(tx.status)} } }, '*');
</script>`,
  );
}

/** The link's time ran out before it was opened or sent. */
export function linkExpiredPage(): string {
  return shell(
    'link-expired',
    'This link has expired',
    '<p>Interactive links only last a few minutes. Go back to your wallet and start again.</p>',
  );
}

/** The transaction itself has expired: the user left the page too long. */
export function expiredPage(tx: Transfer): string {
  return shell(
    'expired',
    'This transaction has expired',
    `<p>${escape(tx.message ?? 'It waited too long.')} Go back to your wallet and start again.</p>`,
  );
}

export function unknownPage(): string {
  return shell(
    'unknown',
    'Nothing to finish here',
    '<p>This link is not one Prova handed out, or it was already used.</p>',
  );
}

/** GET /more_info: the transaction's status, for a person. */
export function moreInfo(tx: Transfer): string {
  return shell(
    tx.status === 'expired' ? 'expired' : tx.status === 'incomplete' ? 'details' : 'done',
    `${tx.kind === 'deposit' ? 'Deposit' : 'Withdrawal'}: ${tx.status.replace(/_/g, ' ')}`,
    `<p>Transaction <code>${escape(tx.id)}</code>${tx.amountIn ? `, ${escape(tx.amountIn)} ${tx.kind === 'deposit' ? 'USD' : escape(tx.assetCode)} in` : ''}.</p>
${tx.message ? `<p>${escape(tx.message)}</p>` : ''}`,
  );
}
