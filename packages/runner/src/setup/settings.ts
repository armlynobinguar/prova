import { ConfigError, loadConfig } from '@prova/anchor';
import { Keypair } from '@stellar/stellar-sdk';

/** One anchor setting you can change for every run, as the PROVA_* variable it sets. */
export interface SettingSpec {
  key: string;
  group: 'Auth · SEP-10' | 'KYC · SEP-12' | 'Quotes · SEP-38' | 'Payments · SEP-31';
  label: string;
  /** What it changes, in one sentence. */
  help: string;
  /** What the anchor uses when it isn't set. */
  default: string;
  /** Only these values, when there is a fixed list. */
  choices?: string[];
  /** e.g. "s" or "bps", shown after the field. */
  unit?: string;
}

/**
 * The settings a run can change. Scenarios still change the anchor on top of
 * them: a 60 s token in "JWT expires mid-flow" wins over any lifetime here.
 * Keys, URLs and networks are left out: a run makes its own.
 */
export const SETTINGS: readonly SettingSpec[] = [
  {
    key: 'PROVA_JWT_TTL_SECONDS',
    group: 'Auth · SEP-10',
    label: 'Token lifetime',
    help: 'How long a SEP-10 token lasts.',
    default: '86400',
    unit: 's',
  },
  {
    key: 'PROVA_CHALLENGE_TTL_SECONDS',
    group: 'Auth · SEP-10',
    label: 'Challenge lifetime',
    help: 'How long your app has to sign a challenge and send it back.',
    default: '900',
    unit: 's',
  },
  {
    key: 'PROVA_KYC_PROCESSING_SECONDS',
    group: 'KYC · SEP-12',
    label: 'KYC review time',
    help: 'How long a complete customer stays PROCESSING. 0 decides at once.',
    default: '0',
    unit: 's',
  },
  {
    key: 'PROVA_KYC_OUTCOME',
    group: 'KYC · SEP-12',
    label: 'KYC outcome',
    help: 'Where complete customers end up.',
    default: 'ACCEPTED',
    choices: ['ACCEPTED', 'REJECTED'],
  },
  {
    key: 'PROVA_QUOTE_TTL_SECONDS',
    group: 'Quotes · SEP-38',
    label: 'Quote lifetime',
    help: 'How long a firm quote lasts.',
    default: '300',
    unit: 's',
  },
  {
    key: 'PROVA_QUOTE_FEE_BPS',
    group: 'Quotes · SEP-38',
    label: 'Fee',
    help: 'Charged on the sell amount, in basis points: 50 is 0.5%.',
    default: '50',
    unit: 'bps',
  },
  {
    key: 'PROVA_FIAT_RATES',
    group: 'Quotes · SEP-38',
    label: 'Currencies',
    help: 'Units of each currency per 1 USD, like PHP:58.25,MXN:18.40.',
    default: 'PHP:58.25,MXN:18.40',
  },
  {
    key: 'PROVA_SEP31_MIN_AMOUNT',
    group: 'Payments · SEP-31',
    label: 'Smallest amount',
    help: 'The smallest send the anchor accepts.',
    default: '1',
    unit: 'USDC',
  },
  {
    key: 'PROVA_SEP31_MAX_AMOUNT',
    group: 'Payments · SEP-31',
    label: 'Largest amount',
    help: 'The largest send the anchor accepts.',
    default: '10000',
    unit: 'USDC',
  },
  {
    key: 'PROVA_DELIVERY_SECONDS',
    group: 'Payments · SEP-31',
    label: 'Payout time',
    help: 'How long a paid transaction stays pending_receiver before it completes.',
    default: '0',
    unit: 's',
  },
];

/** Settings as PROVA_* variables. Only those that differ from the default are kept. */
export type Settings = Record<string, string>;

export type SettingsCheck = { ok: true; settings: Settings } | { ok: false; problems: string[] };

const KNOWN = new Map(SETTINGS.map((s) => [s.key, s]));

/**
 * Checks settings someone wrote, the way the anchor will read them, and says
 * every problem at once. Blank and default values are dropped, so the file
 * only holds what was changed.
 */
export function checkSettings(input: unknown): SettingsCheck {
  if (typeof input !== 'object' || input === null || Array.isArray(input))
    return { ok: false, problems: ['Settings must be an object of PROVA_* names and values'] };
  const problems: string[] = [];
  const settings: Settings = {};
  for (const [key, raw] of Object.entries(input)) {
    const spec = KNOWN.get(key);
    if (!spec) {
      problems.push(`${key} isn’t a setting a run can change`);
      continue;
    }
    if (typeof raw !== 'string' && typeof raw !== 'number') {
      problems.push(`${key} must be text or a number`);
      continue;
    }
    const value = String(raw).trim();
    if (value === '' || value === spec.default) continue;
    if (spec.choices && !spec.choices.includes(value)) {
      problems.push(`${key} must be one of ${spec.choices.join(', ')}, got "${value}"`);
      continue;
    }
    settings[key] = value;
  }
  try {
    loadConfig({
      PROVA_PUBLIC_URL: 'https://anchor.prova.test',
      PROVA_SIGNING_SECRET: Keypair.random().secret(),
      PROVA_JWT_SECRET: 'x'.repeat(48),
      ...settings,
    });
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    problems.push(...e.problems);
  }
  return problems.length ? { ok: false, problems } : { ok: true, settings };
}
