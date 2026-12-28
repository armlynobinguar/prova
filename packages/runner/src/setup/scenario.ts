import {
  coreScenarios,
  defaultAuthRules,
  defaultFaultRules,
  defaultKycRules,
  defaultSep31Rules,
  defaultTransferRules,
  loadConfig,
  marketFromConfig,
  transferScenarios,
  type Levers,
  type Scenario,
} from '@prova/anchor';
import { Keypair, Networks } from '@stellar/stellar-sdk';
import { ANCHOR_URL } from '../harness.ts';

/** A scenario you wrote. It can borrow a core scenario's check, and the pauses that check relies on. */
export interface CustomScenario extends Scenario {
  /** The core scenario whose check judges it. Without one, the app passes if it finishes without throwing. */
  checkAs?: string;
}

export type ScenarioCheck = { ok: true; scenario: CustomScenario } | { ok: false; problems: string[] };

/** Where your scenarios are listed unless they say otherwise. */
export const YOUR_GROUP = 'Your scenarios';

const CODES = ['S1', 'S10', 'S12', 'S38', 'S31', 'S24', 'S6'];
const STATUSES = [
  'pending_sender',
  'pending_stellar',
  'pending_customer_info_update',
  'pending_receiver',
  'pending_external',
  'completed',
  'refunded',
  'expired',
  'error',
];
const ID = /^[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9-]*$/;

function config() {
  return loadConfig({
    PROVA_PUBLIC_URL: ANCHOR_URL,
    PROVA_SIGNING_SECRET: Keypair.random().secret(),
    PROVA_JWT_SECRET: 'x'.repeat(48),
  });
}

/** The core scenarios as a fresh anchor has them. */
export function coreCatalog(): Scenario[] {
  return coreScenarios(config());
}

/** What each lever holds on a fresh anchor: the fields a step may set, and their kind. */
export function leverDefaults(): Levers {
  return {
    auth: defaultAuthRules(),
    kyc: defaultKycRules(),
    market: marketFromConfig(config()),
    sep31: defaultSep31Rules(),
    faults: defaultFaultRules(),
    transfers: defaultTransferRules(),
  };
}

/** Fields that start empty but take a value of this kind. */
const NULLABLE: Record<string, 'string' | 'object' | 'array'> = {
  'auth.challengeNetwork': 'string',
  'faults.outage': 'object',
  'market.declinedPairs': 'array',
};

const kind = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown) => typeof v === 'string' && v.trim() !== '';

/**
 * Checks a scenario someone wrote, field by field, against what the anchor can
 * do. Says every problem at once, with where it is: "steps[1].do[0]: …".
 */
export function checkScenario(input: unknown): ScenarioCheck {
  const problems: string[] = [];
  if (!isObject(input)) return { ok: false, problems: ['A scenario must be a JSON object'] };
  // Transfer scenarios count as Prova's own here: an id can't clash with one, and a check can be borrowed from one.
  const core = [...coreCatalog(), ...transferScenarios()];
  const { id, code, group, name, does, expect, checkAs, steps } = input;

  if (typeof id !== 'string' || !ID.test(id))
    problems.push('id must be two lowercase words joined by a dot, like custom.slow-kyc');
  else if (core.some((s) => s.id === id)) problems.push(`id ${id} is a core scenario’s: pick another`);
  if (typeof code !== 'string' || !CODES.includes(code))
    problems.push(`code must be one of ${CODES.join(', ')}`);
  if (group !== undefined && !text(group)) problems.push('group must be text, or left out');
  for (const [key, value] of [
    ['name', name],
    ['does', does],
    ['expect', expect],
  ] as const)
    if (!text(value)) problems.push(`${key} must be a sentence`);
  if (checkAs !== undefined && !core.some((s) => s.id === checkAs))
    problems.push(`checkAs must name a core scenario, like ${core[2]!.id}`);
  if (!Array.isArray(steps)) problems.push('steps must be a list, even an empty one');
  else steps.forEach((step, i) => problems.push(...checkStep(step, `steps[${i}]`)));

  const known = new Set(['id', 'code', 'group', 'name', 'does', 'expect', 'checkAs', 'steps']);
  for (const key of Object.keys(input)) if (!known.has(key)) problems.push(`${key} isn’t part of a scenario`);

  if (problems.length) return { ok: false, problems };
  return {
    ok: true,
    scenario: {
      id: id as string,
      code: code as Scenario['code'],
      group: typeof group === 'string' ? group.trim() : YOUR_GROUP,
      name: (name as string).trim(),
      does: (does as string).trim(),
      expect: (expect as string).trim(),
      ...(checkAs !== undefined ? { checkAs: checkAs as string } : {}),
      steps: steps as Scenario['steps'],
    },
  };
}

function checkStep(step: unknown, at: string): string[] {
  if (!isObject(step)) return [`${at} must be an object with name, when and do`];
  const problems: string[] = [];
  if (!text(step.name)) problems.push(`${at}.name must say what the step is for`);
  problems.push(...checkTrigger(step.when, `${at}.when`));
  if (!Array.isArray(step.do) || step.do.length === 0)
    problems.push(`${at}.do must list at least one action`);
  else step.do.forEach((action, i) => problems.push(...checkAction(action, `${at}.do[${i}]`)));
  return problems;
}

function checkTrigger(when: unknown, at: string): string[] {
  if (!isObject(when)) return [`${at} must be an object like { "on": "start" }`];
  switch (when.on) {
    case 'start':
      return [];
    case 'request': {
      const problems: string[] = [];
      if (typeof when.path !== 'string' || !when.path.startsWith('/'))
        problems.push(`${at}.path must be a path like /sep31/transactions`);
      if (when.method !== undefined && (typeof when.method !== 'string' || !/^[A-Za-z]+$/.test(when.method)))
        problems.push(`${at}.method must be an HTTP method like POST`);
      if (when.nth !== undefined && !(Number.isInteger(when.nth) && (when.nth as number) >= 1))
        problems.push(`${at}.nth must be 1 or more`);
      return problems;
    }
    case 'status':
      return STATUSES.includes(when.status as string)
        ? []
        : [`${at}.status must be a SEP-31 status, like ${STATUSES[3]}`];
    case 'after':
      return typeof when.seconds === 'number' && when.seconds >= 0 ? [] : [`${at}.seconds must be 0 or more`];
    default:
      return [`${at}.on must be start, request, status or after`];
  }
}

function checkAction(action: unknown, at: string): string[] {
  if (!isObject(action)) return [`${at} must be { "set": …, "to": … } or { "outage": … }`];
  if ('outage' in action) {
    const o = action.outage;
    if (!isObject(o)) return [`${at}.outage must be an object with seconds`];
    const problems: string[] = [];
    if (!(typeof o.seconds === 'number' && o.seconds > 0))
      problems.push(`${at}.outage.seconds must be above 0`);
    if (o.paths !== undefined && !(Array.isArray(o.paths) && o.paths.every((p) => typeof p === 'string')))
      problems.push(`${at}.outage.paths must be a list of paths`);
    if (
      o.status !== undefined &&
      !(Number.isInteger(o.status) && (o.status as number) >= 500 && (o.status as number) <= 599)
    )
      problems.push(`${at}.outage.status must be 500 to 599`);
    return problems;
  }
  const levers = leverDefaults() as unknown as Record<string, Record<string, unknown>>;
  const lever = typeof action.set === 'string' ? levers[action.set] : undefined;
  if (!lever) return [`${at}.set must be one of ${Object.keys(levers).join(', ')}`];
  if (!isObject(action.to) || Object.keys(action.to).length === 0)
    return [`${at}.to must be an object of ${action.set} fields`];
  const problems: string[] = [];
  for (const [key, value] of Object.entries(action.to)) {
    const path = `${action.set}.${key}`;
    if (!(key in lever) && !(path in NULLABLE)) {
      problems.push(`${at}: ${action.set} has no ${key}. It has ${Object.keys(lever).join(', ')}`);
      continue;
    }
    const want = NULLABLE[path] ?? kind(lever[key]);
    const got = kind(value);
    if (got !== want && !(got === 'null' && path in NULLABLE))
      problems.push(`${at}: ${path} must be ${want === 'object' ? 'an object' : `a ${want}`}, got ${got}`);
    if (path === 'auth.challengeNetwork' && value === Networks.PUBLIC)
      problems.push(`${at}: Prova only builds challenges for test networks`);
  }
  return problems;
}
