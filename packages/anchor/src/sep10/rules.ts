import type { AnchorConfig } from '../config.ts';

/** A test network other than the anchor's, for challenges signed "for the wrong network". */
export const FUTURENET_PASSPHRASE = 'Test SDF Future Network ; October 2022';

/**
 * How SEP-10 behaves. Like the KYC and SEP-31 rules, it is read on every
 * request, so a scenario can shorten tokens or break challenges between two
 * calls without restarting the anchor.
 */
export interface AuthRules {
  /** Seconds a token lives from POST /auth. */
  jwtTtlSeconds: number;
  /**
   * Build challenges for this network instead of the anchor's, while the
   * response still names the anchor's. A careful wallet refuses to sign. Only
   * test networks are allowed.
   */
  challengeNetwork: string | null;
  /** Sign challenges with a key that is not the SIGNING_KEY in stellar.toml. */
  wrongSigningKey: boolean;
}

export function defaultAuthRules(overrides: Partial<AuthRules> = {}): AuthRules {
  return { jwtTtlSeconds: 24 * 60 * 60, challengeNetwork: null, wrongSigningKey: false, ...overrides };
}

/** The rules the PROVA_JWT_TTL_SECONDS setting describes. */
export function authRulesFromConfig(config: AnchorConfig): AuthRules {
  return defaultAuthRules({ jwtTtlSeconds: config.jwtTtlSeconds });
}
