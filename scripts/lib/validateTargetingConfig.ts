/**
 * scripts/lib/validateTargetingConfig.ts
 *
 * Pure validation logic for the canary targeting config introduced in #695
 * (`NEXT_PUBLIC_<FLAG>_ROLLOUT_PERCENTAGE` / `NEXT_PUBLIC_<FLAG>_ALLOWLIST`),
 * used by scripts/audit-feature-flags.ts (#697) to catch malformed config in
 * CI instead of letting it degrade silently at runtime.
 *
 * Deliberately has no filesystem or process dependencies — it's pure string
 * validation — so it can be unit tested directly without exercising the
 * audit script's file-scanning CLI entrypoint.
 */

import { isValidStellarAddress } from '../../src/lib/featureFlagTargeting';

export const ROLLOUT_PERCENTAGE_SUFFIX = '_ROLLOUT_PERCENTAGE';
export const ALLOWLIST_SUFFIX = '_ALLOWLIST';

/** Matches the flag base out of e.g. NEXT_PUBLIC_INSURANCE_POOL_ROLLOUT_PERCENTAGE -> INSURANCE_POOL */
const ROLLOUT_VAR_PATTERN = /^NEXT_PUBLIC_([A-Z0-9_]+)_ROLLOUT_PERCENTAGE$/;
const ALLOWLIST_VAR_PATTERN = /^NEXT_PUBLIC_([A-Z0-9_]+)_ALLOWLIST$/;

export interface TargetingConfigIssue {
  /** The env var name that failed validation, e.g. NEXT_PUBLIC_INSURANCE_POOL_ROLLOUT_PERCENTAGE */
  variable: string;
  /** The flag base the variable belongs to, e.g. INSURANCE_POOL */
  flag: string;
  kind: 'rollout-percentage' | 'allowlist';
  /** The raw, unparsed value that failed validation. */
  value: string;
  reason: string;
}

/**
 * Validates a rollout percentage value. An empty/unset value is valid (no
 * percentage targeting configured) — this only reports genuinely malformed
 * *set* values: non-numeric, fractional, negative, or over 100. This mirrors
 * src/lib/featureFlagTargeting.ts's normalizeRolloutPercentage(), which
 * treats the same malformed shapes as "unset" at runtime rather than
 * crashing; the point of this check is to catch that silent runtime
 * fallback in review instead.
 */
export function validateRolloutPercentage(raw: string | undefined): {
  valid: boolean;
  reason?: string;
} {
  const trimmed = (raw ?? '').trim();
  if (trimmed === '') return { valid: true };

  if (!/^\d+$/.test(trimmed)) {
    return {
      valid: false,
      reason: `"${trimmed}" is not a plain non-negative integer (no decimals, signs, or extra characters)`,
    };
  }

  const n = Number(trimmed);
  if (n > 100) {
    return { valid: false, reason: `${n} is out of range — must be between 0 and 100` };
  }

  return { valid: true };
}

/**
 * Validates a comma-separated allowlist string. Returns every entry that
 * isn't a syntactically valid Stellar address (see
 * src/lib/featureFlagTargeting.ts's isValidStellarAddress). An empty/unset
 * value, or one that's only whitespace/commas, is valid (no allowlist
 * configured).
 */
export function validateAllowlist(raw: string | undefined): {
  valid: boolean;
  invalidEntries: string[];
} {
  const trimmed = (raw ?? '').trim();
  if (trimmed === '') return { valid: true, invalidEntries: [] };

  const invalidEntries = trimmed
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .filter((entry) => !isValidStellarAddress(entry));

  return { valid: invalidEntries.length === 0, invalidEntries };
}

/**
 * Scans a flat map of env var name -> raw value (as read from
 * .env.local.example, or process.env) for every
 * `NEXT_PUBLIC_<FLAG>_ROLLOUT_PERCENTAGE` / `NEXT_PUBLIC_<FLAG>_ALLOWLIST`
 * entry and validates it, returning one issue per malformed variable (an
 * allowlist with multiple bad addresses is still a single issue, listing
 * every bad address in the reason).
 */
export function auditTargetingEntries(entries: Record<string, string>): TargetingConfigIssue[] {
  const issues: TargetingConfigIssue[] = [];

  for (const [variable, value] of Object.entries(entries)) {
    const rolloutMatch = variable.match(ROLLOUT_VAR_PATTERN);
    if (rolloutMatch) {
      const result = validateRolloutPercentage(value);
      if (!result.valid) {
        issues.push({
          variable,
          flag: rolloutMatch[1],
          kind: 'rollout-percentage',
          value,
          reason: result.reason ?? 'invalid rollout percentage',
        });
      }
      continue;
    }

    const allowlistMatch = variable.match(ALLOWLIST_VAR_PATTERN);
    if (allowlistMatch) {
      const result = validateAllowlist(value);
      if (!result.valid) {
        issues.push({
          variable,
          flag: allowlistMatch[1],
          kind: 'allowlist',
          value,
          reason: `contains ${result.invalidEntries.length} malformed address(es): ${result.invalidEntries.join(', ')}`,
        });
      }
    }
  }

  return issues;
}
