import { passphraseFor } from './known.ts';
import { errorText, str } from './read.ts';
import { isAccount, readChallenge } from './stellar.ts';
import { check, type Check, type Checker } from './types.ts';

/** GET /auth: asks for a challenge for a real account. */
const checkRequest: Checker = (call) => {
  const params = new URL(call.url).searchParams;
  const out = [
    isAccount(params.get('account') ?? '')
      ? check('account', true, 'Asks for a challenge for a valid account', 'SEP-10')
      : check('account', false, 'account must be a Stellar address (G…, M… or C…)', 'SEP-10'),
  ];
  const wanted = params.get('home_domain');
  if (wanted && call.status === 400 && /home_domain/.test(errorText(call.responseBody) ?? '')) {
    const how = `To stand in for ${wanted}, start Prova with PROVA_HOME_DOMAIN=${wanted}`;
    out.push(check('home-domain', null, how, 'Prova'));
  }
  return out;
};

/** POST /auth: the challenge was one to sign, and was signed by the right account, once. */
const checkSigned: Checker = (call, known) => {
  const xdr = str(call.requestBody, 'transaction');
  if (!xdr) return [check('challenge', false, 'Sends no transaction: the signed challenge', 'SEP-10')];
  const signingKey = known.tomlFor(call)?.signingKey ?? null;
  const challenge = readChallenge(xdr, passphraseFor(known, call), signingKey);
  if (!challenge) return [check('challenge', false, 'The transaction sent is not valid XDR', 'SEP-10')];

  const out: Check[] = [
    challenge.signedByClient
      ? check('client-signature', true, 'Challenge signed with the client account', 'SEP-10')
      : check(
          'client-signature',
          false,
          'The client account’s signature is missing, or is for another network',
          'SEP-10',
        ),
  ];
  if (signingKey) {
    out.push(
      challenge.signedByAnchor && challenge.source === signingKey
        ? check(
            'anchor-signature',
            true,
            'The anchor’s SIGNING_KEY signed it, on the right network',
            'SEP-10',
          )
        : check(
            'anchor-signature',
            false,
            'Signed a challenge the SIGNING_KEY never signed for this network: refuse it instead',
            'SEP-10',
          ),
    );
  }
  if (challenge.expiresAt !== null && call.at > challenge.expiresAt * 1000)
    out.push(check('challenge-time', false, 'The challenge had already expired when it was sent', 'SEP-10'));
  if (known.spentChallenges.has(challenge.hash))
    out.push(check('replay', false, 'This challenge was already exchanged: ask for a new one', 'SEP-10'));
  return out;
};

export const checkAuth: Checker = (call, known) => {
  if (call.method === 'GET') return checkRequest(call, known);
  return call.method === 'POST' ? checkSigned(call, known) : [];
};
