import type { CallRecord } from '@prova/anchor';
import type { Keypair } from '@stellar/stellar-sdk';
import type { WarpRecord } from '../pacing.ts';
import type { RunReport } from '../types.ts';
import type { Inbox, Received } from './inbox.ts';
import type { ProbeHttp } from './http.ts';
import type { Target } from './target.ts';

/** The parts of a real anchor Prova probes, in the order it meets them. */
export type ProbeGroup = 'SEP-1' | 'SEP-10' | 'SEP-12' | 'SEP-38' | 'SEP-31' | 'Callbacks';

/**
 * What one probe found. Struck: the anchor did what the SEP asks. Refused: it
 * didn't. Unchecked: Prova couldn't tell, and says why (no token, a wait too
 * long to sit through, a feature the anchor doesn't offer).
 */
export interface Finding {
  verdict: 'struck' | 'refused' | 'unchecked';
  reason: string;
  cited?: string[];
  /** Stop here: nothing after this probe can run, or should. */
  stop?: boolean;
  /** Requests an earlier probe made that this verdict rests on, shown with its own. */
  calls?: CallRecord[];
}

/** One check of a real anchor against a SEP. */
export interface Probe {
  /** Stable, like `sep10.expired`: `--only` takes these or their prefix. */
  id: string;
  /** Short, like `A10`. */
  code: string;
  group: ProbeGroup;
  name: string;
  /** What Prova sends. */
  does: string;
  /** What a compliant anchor does. */
  expect: string;
  /** Others need what this one learns (a token, a customer), so it runs even when `--only` leaves it out. */
  feeds?: boolean;
  run(ctx: ProbeContext): Promise<Finding>;
}

/** A probe Prova couldn't decide, kept beside the verdicts so a report says what it didn't check. */
export interface Unchecked {
  id: string;
  code: string;
  group: ProbeGroup;
  name: string;
  does: string;
  expect: string;
  reason: string;
  cited: string[];
  calls: CallRecord[];
}

/** The asset SEP-31 receives, as SEP-31 and SEP-38 each name it. */
export interface ReceiveAsset {
  code: string;
  issuer: string | null;
  /** Asset Identification Format, e.g. stellar:USDC:G…, once SEP-38 named it. */
  id: string | null;
}

/** What the probes learn as they go, for the ones after them. */
export interface Learned {
  toml: Record<string, string> | null;
  /** The request that read the toml, for the probes that judge what it said. */
  tomlCall: CallRecord | null;
  signingKey: string | null;
  endpoints: { auth?: string; kyc?: string; quotes?: string; payments?: string };
  challenge: { xdr: string; passphrase: string; call: CallRecord } | null;
  signedChallenge: string | null;
  token: string | null;
  sep31: {
    asset: ReceiveAsset;
    minAmount: number | null;
    maxAmount: number | null;
    quotesRequired: boolean;
    quotesSupported: boolean;
    senderType: string;
    receiverType: string;
  } | null;
  sep38: { sell: string; buy: string; buyMethod: string | null; country: string | null } | null;
  /** What SEP-12 asks of each customer type, as GET /customer describes it. */
  fields: { sender: FieldMap | null; receiver: FieldMap | null };
  customers: {
    sender: string | null;
    senderStatus: string | null;
    receiver: string | null;
    receiverStatus: string | null;
  };
  transaction: { id: string } | null;
  /** Where the callback probes start reading the inbox, and the callback they read. */
  callback: { from: number; received: Received | null } | null;
}

/** One SEP-9 field as SEP-12 describes it. */
export interface FieldSpec {
  type?: string;
  description?: string;
  choices?: string[];
  optional?: boolean;
}

export type FieldMap = Record<string, FieldSpec>;

/** Everything a probe gets. */
export interface ProbeContext {
  target: Target;
  http: ProbeHttp;
  /** The throwaway Testnet account Prova logs in as. */
  keypair: Keypair;
  now: () => number;
  /** Real waiting in a probe run; a test passes one that moves a clock. */
  sleep: (ms: number) => Promise<void>;
  /** The longest Prova waits for something to expire. Longer waits leave the probe unchecked. */
  maxWaitMs: number;
  /** Where the anchor can reach Prova's callback receiver, or null when it can't. */
  inbox: Inbox | null;
  /** How long to wait for a callback, in real ms. */
  callbackWaitMs: number;
  learned: Learned;
  /** Records a pause, for the evidence. */
  wait: (ms: number, why: string) => Promise<void>;
}

/** What is known about a probe run besides its verdicts. */
export interface ProbeInfo {
  /** What was asked for: a home domain or a URL. */
  target: string;
  homeDomain: string;
  tomlUrl: string;
  network: string | null;
  signingKey: string | null;
  /** The throwaway account Prova logged in as. Its secret is never kept. */
  account: string;
  funded: boolean;
  maxWaitMs: number;
  callbackUrl: string | null;
  unchecked: Unchecked[];
  /** Why Prova stopped early, when it did: a toml it couldn't read, or one for another network. */
  stopped: string | null;
}

/** A probe run: a report like any run's, with the probes as its scenarios. */
export interface ProbeReport extends RunReport {
  probe: ProbeInfo;
}

/** Whether a report is a probe of a real anchor rather than a run of an app. */
export function isProbeReport(report: RunReport): report is ProbeReport {
  const probe = (report as Partial<ProbeReport>).probe;
  return typeof probe === 'object' && probe !== null && Array.isArray(probe.unchecked);
}

export type { WarpRecord };
