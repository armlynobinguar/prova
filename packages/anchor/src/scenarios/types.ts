import type { FaultRules } from '../faults/rules.ts';
import type { AuthRules } from '../sep10/rules.ts';
import type { KycRules } from '../sep12/rules.ts';
import type { Sep31Rules } from '../sep31/rules.ts';
import type { Sep31Status } from '../sep31/transaction.ts';
import type { Market } from '../sep38/market.ts';
import type { TransferRules } from '../transfer/rules.ts';

/**
 * Everything a scenario can change. Each is the very object the routes read on
 * every request, so changing a field here changes the anchor's next answer.
 */
export interface Levers {
  auth: AuthRules;
  kyc: KycRules;
  market: Market;
  sep31: Sep31Rules;
  faults: FaultRules;
  /** SEP-24 and SEP-6 deposits and withdrawals. */
  transfers: TransferRules;
}

export type LeverName = keyof Levers;

/** What a step does: change some rules, or take the anchor down for a while. */
export type Action =
  | { [K in LeverName]: { set: K; to: Partial<Levers[K]> } }[LeverName]
  | { outage: { seconds: number; paths?: string[]; status?: number } };

/** When a step fires. Every step fires once per run. */
export type Trigger =
  /** As the scenario starts. */
  | { on: 'start' }
  /** When a request arrives whose path starts with `path` (and method matches), before it is answered. `nth` counts from 1. */
  | { on: 'request'; path: string; method?: string; nth?: number }
  /** When a SEP-31 transaction reaches this status. */
  | { on: 'status'; status: Sep31Status }
  /** This many seconds after the scenario started. */
  | { on: 'after'; seconds: number };

export interface Step {
  /** What the step is for, in a few words: shown in the log. */
  name: string;
  when: Trigger;
  do: Action[];
}

export type ScenarioCode = 'S1' | 'S10' | 'S12' | 'S38' | 'S31' | 'S24' | 'S6';

export interface Scenario {
  /** Stable id, e.g. `sep10.jwt-expires`. */
  id: string;
  code: ScenarioCode;
  /** The group it is listed under, e.g. "Auth · SEP-10". */
  group: string;
  name: string;
  /** What Prova does, e.g. "returns 401 after 60 s". */
  does: string;
  /** What a good app does about it, e.g. "re-authenticates once". The runner (Day 5) checks it. */
  expect: string;
  steps: Step[];
}

/** One step that fired, for the log and for checks to cite as evidence. */
export interface StepRecord {
  scenario: string;
  step: string;
  at: number;
  /** The trigger that fired it, in words: "on start", "on POST /sep31/transactions (1st)". */
  trigger: string;
  /** What it changed, in words: "auth.jwtTtlSeconds = 60". */
  did: string[];
}
