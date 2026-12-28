import { fill, required } from '../fill.ts';
import { isAuthError, needEndpoint, needToken, refused, secs, struck, unchecked } from '../finding.ts';
import { cite, type Reply } from '../http.ts';
import type { FieldMap, Finding, Probe, ProbeContext } from '../types.ts';

const STATUSES = ['ACCEPTED', 'PROCESSING', 'NEEDS_INFO', 'REJECTED'];

interface CustomerView {
  id?: unknown;
  status?: unknown;
  fields?: FieldMap;
  provided_fields?: FieldMap;
}

const view = (reply: Reply) => (reply.body ?? {}) as CustomerView;

const typeOf = (ctx: ProbeContext, who: 'sender' | 'receiver') =>
  who === 'sender'
    ? (ctx.learned.sep31?.senderType ?? 'sep31-sender')
    : (ctx.learned.sep31?.receiverType ?? 'sep31-receiver');

function ready(ctx: ProbeContext): Finding | null {
  return needEndpoint(ctx, 'kyc', 'KYC_SERVER') ?? needToken(ctx);
}

const getCustomer = (
  ctx: ProbeContext,
  query: Record<string, string | undefined>,
  token: string | null = ctx.learned.token,
) => ctx.http.send('SEP-12', 'GET', `${ctx.learned.endpoints.kyc}/customer`, { query, token });

const putCustomer = (ctx: ProbeContext, body: Record<string, unknown>) =>
  ctx.http.send('SEP-12', 'PUT', `${ctx.learned.endpoints.kyc}/customer`, {
    json: body,
    token: ctx.learned.token,
  });

/** Asks what a new customer of this type must give, and keeps it. */
async function fieldsFor(
  ctx: ProbeContext,
  who: 'sender' | 'receiver',
): Promise<{ reply: Reply; fields: FieldMap | null }> {
  const reply = await getCustomer(ctx, { type: typeOf(ctx, who) });
  const fields = reply.status === 200 && view(reply).fields ? view(reply).fields! : null;
  ctx.learned.fields[who] = fields;
  return { reply, fields };
}

const fieldsProbe: Probe = {
  id: 'sep12.fields',
  code: 'K1',
  group: 'SEP-12',
  name: 'Says what a new customer must give',
  does: 'Prova asks GET /customer for the sender type before registering anyone',
  expect: 'answers 200 with status NEEDS_INFO and the fields it needs',
  feeds: true,
  async run(ctx) {
    const not = ready(ctx);
    if (not) return not;
    const { reply, fields } = await fieldsFor(ctx, 'sender');
    const status = view(reply).status;
    if (reply.status !== 200)
      return refused(`GET /customer for a new ${typeOf(ctx, 'sender')} got ${reply.status || 'no answer'}`, [
        cite(reply),
      ]);
    const names = Object.keys(fields ?? {});
    const cited = [
      cite(reply),
      `status ${String(status)}; fields: ${names.join(', ') || '(none)'}; required: ${required(fields).join(', ') || '(none)'}`,
    ];
    if (status !== 'NEEDS_INFO')
      return refused(`A customer nobody registered is ${String(status)}, not NEEDS_INFO`, cited);
    if (names.length === 0) return refused('NEEDS_INFO, but no fields say what is needed', cited);
    return struck(`Asks a new ${typeOf(ctx, 'sender')} for ${names.length} fields`, cited);
  },
};

const missing: Probe = {
  id: 'sep12.missing',
  code: 'K2',
  group: 'SEP-12',
  name: 'Says what is still missing',
  does: 'Prova registers the sender with only its first required field, then asks for it back',
  expect: 'keeps it NEEDS_INFO and lists the required fields not yet given',
  async run(ctx) {
    const not = ready(ctx);
    if (not) return not;
    const needed = required(ctx.learned.fields.sender);
    if (needed.length < 2)
      return unchecked('The sender type needs fewer than two fields: nothing to leave out');
    const [first, ...rest] = needed as [string, ...string[]];
    const { values } = fill({ [first]: ctx.learned.fields.sender![first]! });
    if (!(first in values))
      return unchecked(`The first required field, ${first}, is a file Prova doesn’t upload`);
    const put = await putCustomer(ctx, { type: typeOf(ctx, 'sender'), ...values });
    const id = view(put).id;
    if (put.status < 200 || put.status >= 300 || typeof id !== 'string')
      return refused(`Giving only ${first} got ${put.status || 'no answer'}, not 200 with an id`, [
        cite(put),
      ]);
    ctx.learned.customers.sender = id;
    const got = await getCustomer(ctx, { id, type: typeOf(ctx, 'sender') });
    const still = required(view(got).fields);
    const cited = [
      cite(put),
      cite(got),
      `status ${String(view(got).status)}; still asks for ${still.join(', ') || '(nothing)'}`,
    ];
    if (view(got).status !== 'NEEDS_INFO')
      return refused(
        `With only ${first}, the customer is ${String(view(got).status)}, not NEEDS_INFO`,
        cited,
      );
    const unnamed = rest.filter((f) => !(f in (view(got).fields ?? {})));
    if (unnamed.length)
      return refused(`NEEDS_INFO, but it doesn’t say it still needs ${unnamed.join(', ')}`, cited);
    return struck(`Still asks for ${rest.join(', ')}`, cited);
  },
};

/** Registers a customer with every required field, and waits a little for a decision. */
async function register(ctx: ProbeContext, who: 'sender' | 'receiver'): Promise<Finding> {
  const not = ready(ctx);
  if (not) return not;
  const cited: string[] = [];
  let fields = ctx.learned.fields[who];
  if (!fields) {
    const asked = await fieldsFor(ctx, who);
    cited.push(cite(asked.reply));
    fields = asked.fields;
  }
  if (!fields) return unchecked(`GET /customer gave no fields for a ${typeOf(ctx, who)}`, cited);
  const { values, files } = fill(fields);
  const known = who === 'sender' ? ctx.learned.customers.sender : null;
  const put = await putCustomer(ctx, { ...(known ? { id: known } : {}), type: typeOf(ctx, who), ...values });
  cited.push(cite(put));
  const id = view(put).id;
  if (put.status < 200 || put.status >= 300 || typeof id !== 'string')
    return refused(
      `Registering a ${typeOf(ctx, who)} got ${put.status || 'no answer'}, not 200 with an id`,
      cited,
    );
  ctx.learned.customers[who] = id;
  let got = await getCustomer(ctx, { id, type: typeOf(ctx, who) });
  // Some anchors decide in a few seconds: wait for them, within what Prova waits at all.
  const until = ctx.now() + Math.min(ctx.maxWaitMs, 10_000);
  while (view(got).status === 'PROCESSING' && ctx.now() < until) {
    await ctx.wait(2000, 'Prova waits for SEP-12 to decide');
    got = await getCustomer(ctx, { id, type: typeOf(ctx, who) });
  }
  cited.push(cite(got));
  const status = String(view(got).status);
  ctx.learned.customers[who === 'sender' ? 'senderStatus' : 'receiverStatus'] = status;
  cited.push(`Gave ${Object.keys(values).join(', ') || 'nothing'}; status ${status}`);
  if (!STATUSES.includes(status))
    return refused(`The customer’s status is "${status}", which SEP-12 doesn’t have`, cited);
  if (status === 'NEEDS_INFO') {
    const still = required(view(got).fields);
    if (files.length && still.every((f) => files.includes(f)))
      return unchecked(
        `The ${typeOf(ctx, who)} also needs files (${files.join(', ')}), which Prova doesn’t upload`,
        cited,
      );
    return refused(
      `Every required field was given and it still asks for ${still.join(', ') || 'something it doesn’t name'}`,
      cited,
    );
  }
  if (status === 'PROCESSING')
    return struck(`Registered ${id}, still PROCESSING after ${secs(Math.min(ctx.maxWaitMs, 10_000))}`, cited);
  return struck(`Registered ${id}: ${status}`, cited);
}

const sender: Probe = {
  id: 'sep12.sender',
  code: 'K3',
  group: 'SEP-12',
  name: 'Registers a sender',
  does: 'Prova puts a sender with every required field, made up, then reads its status',
  expect: 'answers with an id, and GET /customer gives one of SEP-12’s statuses',
  feeds: true,
  run: (ctx) => register(ctx, 'sender'),
};

const receiver: Probe = {
  id: 'sep12.receiver',
  code: 'K4',
  group: 'SEP-12',
  name: 'Registers a receiver',
  does: 'Prova puts a receiver with every required field, made up, then reads its status',
  expect: 'answers with an id, and GET /customer gives one of SEP-12’s statuses',
  feeds: true,
  run: (ctx) => register(ctx, 'receiver'),
};

const noToken: Probe = {
  id: 'sep12.no-token',
  code: 'K5',
  group: 'SEP-12',
  name: 'Refuses customers without a token',
  does: 'Prova asks GET /customer with no Authorization header',
  expect: 'refuses it with 401 or 403',
  async run(ctx) {
    const not = needEndpoint(ctx, 'kyc', 'KYC_SERVER');
    if (not) return not;
    const reply = await getCustomer(ctx, { type: typeOf(ctx, 'sender') }, null);
    if (isAuthError(reply.status)) return struck('Customer data needs a token', [cite(reply)]);
    return refused(`GET /customer without a token got ${reply.status || 'no answer'}, not 401 or 403`, [
      cite(reply),
    ]);
  },
};

export const SEP12_PROBES: readonly Probe[] = [fieldsProbe, missing, sender, receiver, noToken];
