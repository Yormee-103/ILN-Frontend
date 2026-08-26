/**
 * Canary cohort targeting for feature flags (#695).
 *
 * Complements the plain boolean `NEXT_PUBLIC_*_ENABLED` flags with two
 * optional, additive targeting modes so a risk-sensitive feature (e.g. the
 * insurance pool UI) can be rolled out to a small cohort first instead of
 * flipping on for every wallet at once:
 *
 *  - **Allowlist**: a comma-separated list of Stellar wallet addresses that
 *    always see the feature, regardless of the rollout percentage.
 *  - **Rollout percentage**: an integer 0-100. A wallet address is
 *    deterministically hashed into a stable bucket in [0, 100); if the
 *    bucket is below the configured percentage, the feature is on for that
 *    wallet. The same address always lands in the same bucket, so a given
 *    user's on/off state doesn't flicker between page loads or across
 *    a percentage that hasn't changed.
 *
 * A flag resolves to "on" for a given wallet if the global `_ENABLED` flag
 * is `true`, OR the wallet is allowlisted, OR the wallet falls inside the
 * rollout percentage. With no wallet connected, only the global flag and
 * (an empty) rollout can apply — allowlisting requires a known address.
 */

/** Stellar public key: 'G' + 55 base32 (A-Z, 2-7) characters, 56 chars total. */
const STELLAR_ADDRESS_PATTERN = /^G[A-Z2-7]{55}$/;

export function isValidStellarAddress(address: string): boolean {
  return STELLAR_ADDRESS_PATTERN.test(address.trim());
}

/**
 * Parses a comma-separated allowlist string into a list of normalized,
 * valid Stellar addresses. Blank entries and malformed addresses are
 * silently dropped — callers that need to *report* malformed entries
 * (e.g. the CI audit in #697) should validate the raw string themselves
 * with {@link isValidStellarAddress} instead of relying on this function.
 */
export function parseAllowlist(raw: string | undefined | null): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim().toUpperCase())
    .filter((entry) => entry.length > 0 && isValidStellarAddress(entry));
}

export function isAddressAllowlisted(
  address: string | undefined | null,
  allowlist: string[]
): boolean {
  if (!address) return false;
  const normalized = address.trim().toUpperCase();
  return allowlist.includes(normalized);
}

/**
 * Deterministically hashes a string to a bucket in [0, 100).
 *
 * Uses FNV-1a (32-bit) purely for its speed and even distribution — this is
 * not a security boundary, just a stable way to bucket wallet addresses.
 */
export function hashToBucket(value: string): number {
  let hash = 0x811c9dc5; // FNV offset basis
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193); // FNV prime
  }
  // >>> 0 converts to an unsigned 32-bit integer before reducing mod 100.
  return (hash >>> 0) % 100;
}

/**
 * Normalizes a rollout percentage to an integer in [0, 100]. Returns
 * `undefined` for anything unset, non-numeric, or out of range — malformed
 * input degrades to "no percentage targeting applies" rather than clamping
 * into range, so a config typo (e.g. "1000") can't silently become "always
 * on for everyone" via an accidental clamp to 100.
 */
export function normalizeRolloutPercentage(value: number | string | undefined): number | undefined {
  if (value === undefined || value === '') return undefined;
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) return undefined;
  return Math.floor(parsed);
}

export function isAddressInRollout(
  address: string | undefined | null,
  percentage: number | string | undefined
): boolean {
  const pct = normalizeRolloutPercentage(percentage);
  if (!pct || !address) return false;
  return hashToBucket(address.trim().toUpperCase()) < pct;
}

export interface FeatureFlagTargetingOptions {
  /** The flag's global boolean switch (`NEXT_PUBLIC_*_ENABLED`). */
  enabled: boolean;
  /** Raw comma-separated allowlist string, or an already-parsed list. */
  allowlist?: string | string[];
  /** Rollout percentage, 0-100 (string from env, or a number). */
  rolloutPercentage?: number | string;
  /** Connected wallet address, if any. */
  walletAddress?: string | null;
}

/**
 * Resolves whether a feature is enabled for the current wallet, combining
 * the global flag, allowlist, and rollout percentage per the module doc
 * above. This is the single entry point components should use instead of
 * checking `*_ENABLED` directly once a flag adopts canary targeting.
 */
export function resolveFeatureFlag(options: FeatureFlagTargetingOptions): boolean {
  if (options.enabled) return true;

  const allowlist = Array.isArray(options.allowlist)
    ? options.allowlist
    : parseAllowlist(options.allowlist);

  if (isAddressAllowlisted(options.walletAddress, allowlist)) return true;

  return isAddressInRollout(options.walletAddress, options.rolloutPercentage);
}
