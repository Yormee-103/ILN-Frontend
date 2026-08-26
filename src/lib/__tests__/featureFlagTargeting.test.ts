import { describe, it, expect } from 'vitest';
import {
  isValidStellarAddress,
  parseAllowlist,
  isAddressAllowlisted,
  hashToBucket,
  normalizeRolloutPercentage,
  isAddressInRollout,
  resolveFeatureFlag,
} from '@/lib/featureFlagTargeting';

// Syntactically valid-looking Stellar public keys (56 chars, 'G' + base32).
const ADDR_A = 'GBIPW5ELSZAHOV4DKRY7GNU3CJQX6FMT2BIPW5ELSZAHOV4DKRY7GNU3';
const ADDR_B = 'GCJQX6FMT2BIPW5ELSZAHOV4DKRY7GNU3CJQX6FMT2BIPW5ELSZAHOV4';

describe('isValidStellarAddress', () => {
  it('accepts a well-formed 56-character G... address', () => {
    expect(isValidStellarAddress(ADDR_A)).toBe(true);
  });

  it('rejects an address not starting with G', () => {
    expect(isValidStellarAddress('A' + ADDR_A.slice(1))).toBe(false);
  });

  it('rejects an address that is too short', () => {
    expect(isValidStellarAddress('GABCDEFG')).toBe(false);
  });

  it('rejects an address that is too long', () => {
    expect(isValidStellarAddress(ADDR_A + 'X')).toBe(false);
  });

  it('rejects lowercase addresses', () => {
    expect(isValidStellarAddress(ADDR_A.toLowerCase())).toBe(false);
  });

  it('rejects addresses containing invalid base32 characters (0, 1, 8, 9)', () => {
    // Same length as a real address (56 chars), with a '0' swapped in — so
    // this fails on character set, not length.
    const withInvalidChar = 'G0' + ADDR_A.slice(2);
    expect(withInvalidChar).toHaveLength(56);
    expect(isValidStellarAddress(withInvalidChar)).toBe(false);
  });
});

describe('parseAllowlist', () => {
  it('returns an empty array for undefined, null, or empty input', () => {
    expect(parseAllowlist(undefined)).toEqual([]);
    expect(parseAllowlist(null)).toEqual([]);
    expect(parseAllowlist('')).toEqual([]);
  });

  it('parses a comma-separated list of valid addresses', () => {
    expect(parseAllowlist(`${ADDR_A},${ADDR_B}`)).toEqual([ADDR_A, ADDR_B]);
  });

  it('trims whitespace around entries', () => {
    expect(parseAllowlist(`  ${ADDR_A} , ${ADDR_B}  `)).toEqual([ADDR_A, ADDR_B]);
  });

  it('drops empty entries from trailing/double commas', () => {
    expect(parseAllowlist(`${ADDR_A},,${ADDR_B},`)).toEqual([ADDR_A, ADDR_B]);
  });

  it('silently drops malformed addresses rather than throwing', () => {
    expect(parseAllowlist(`${ADDR_A},not-an-address,${ADDR_B}`)).toEqual([ADDR_A, ADDR_B]);
  });

  it('normalizes case to uppercase', () => {
    expect(parseAllowlist(ADDR_A.toLowerCase())).toEqual([ADDR_A]);
  });
});

describe('isAddressAllowlisted', () => {
  const allowlist = [ADDR_A];

  it('returns true for an allowlisted address', () => {
    expect(isAddressAllowlisted(ADDR_A, allowlist)).toBe(true);
  });

  it('is case-insensitive', () => {
    expect(isAddressAllowlisted(ADDR_A.toLowerCase(), allowlist)).toBe(true);
  });

  it('returns false for an address not on the list', () => {
    expect(isAddressAllowlisted(ADDR_B, allowlist)).toBe(false);
  });

  it('returns false for an undefined or null address', () => {
    expect(isAddressAllowlisted(undefined, allowlist)).toBe(false);
    expect(isAddressAllowlisted(null, allowlist)).toBe(false);
  });

  it('returns false against an empty allowlist', () => {
    expect(isAddressAllowlisted(ADDR_A, [])).toBe(false);
  });
});

describe('hashToBucket', () => {
  it('is deterministic for the same input', () => {
    expect(hashToBucket(ADDR_A)).toBe(hashToBucket(ADDR_A));
  });

  it('always returns a value in [0, 100)', () => {
    const addresses = [ADDR_A, ADDR_B, 'GXXXX', '', 'a-very-different-string-entirely'];
    for (const addr of addresses) {
      const bucket = hashToBucket(addr);
      expect(bucket).toBeGreaterThanOrEqual(0);
      expect(bucket).toBeLessThan(100);
      expect(Number.isInteger(bucket)).toBe(true);
    }
  });

  it('distributes a sample of addresses across a meaningful range of buckets', () => {
    const buckets = new Set<number>();
    for (let i = 0; i < 500; i++) {
      buckets.add(hashToBucket(`GADDRESS${i}PADDING234567ABCDEFGHIJKLMNOPQRSTUVWXYZAB`));
    }
    // Not asserting a specific count (hash distribution isn't guaranteed
    // perfectly uniform) — just that it isn't collapsing onto a handful of
    // buckets, which would make percentage targeting meaningless.
    expect(buckets.size).toBeGreaterThan(50);
  });
});

describe('normalizeRolloutPercentage', () => {
  it('returns undefined when unset', () => {
    expect(normalizeRolloutPercentage(undefined)).toBeUndefined();
    expect(normalizeRolloutPercentage('')).toBeUndefined();
  });

  it('parses a valid numeric string', () => {
    expect(normalizeRolloutPercentage('25')).toBe(25);
  });

  it('accepts a number directly', () => {
    expect(normalizeRolloutPercentage(50)).toBe(50);
  });

  it('accepts the boundary values 0 and 100', () => {
    expect(normalizeRolloutPercentage('0')).toBe(0);
    expect(normalizeRolloutPercentage('100')).toBe(100);
  });

  it('treats a negative percentage as unset rather than clamping to 0', () => {
    expect(normalizeRolloutPercentage('-5')).toBeUndefined();
  });

  it('treats a percentage over 100 as unset rather than clamping to 100', () => {
    expect(normalizeRolloutPercentage('150')).toBeUndefined();
  });

  it('treats a non-numeric value as unset', () => {
    expect(normalizeRolloutPercentage('not-a-number')).toBeUndefined();
  });

  it('floors a fractional percentage', () => {
    expect(normalizeRolloutPercentage('42.9')).toBe(42);
  });
});

describe('isAddressInRollout', () => {
  it('returns false when the percentage is unset', () => {
    expect(isAddressInRollout(ADDR_A, undefined)).toBe(false);
  });

  it('returns false when the percentage is 0', () => {
    expect(isAddressInRollout(ADDR_A, 0)).toBe(false);
  });

  it('returns true for every address when the percentage is 100', () => {
    expect(isAddressInRollout(ADDR_A, 100)).toBe(true);
    expect(isAddressInRollout(ADDR_B, 100)).toBe(true);
  });

  it('returns false when there is no wallet address', () => {
    expect(isAddressInRollout(undefined, 100)).toBe(false);
    expect(isAddressInRollout(null, 100)).toBe(false);
  });

  it('is deterministic: the same address and percentage always agree', () => {
    const first = isAddressInRollout(ADDR_A, 50);
    const second = isAddressInRollout(ADDR_A, 50);
    expect(first).toBe(second);
  });

  it('a wallet inside a smaller rollout is also inside every larger rollout (monotonic)', () => {
    const bucket = hashToBucket(ADDR_A.toUpperCase());
    // Once a wallet's bucket is below some percentage P, it stays below
    // every percentage > P — raising the rollout only ever adds wallets.
    for (let pct = bucket + 1; pct <= 100; pct++) {
      expect(isAddressInRollout(ADDR_A, pct)).toBe(true);
    }
    if (bucket > 0) {
      expect(isAddressInRollout(ADDR_A, bucket)).toBe(false);
    }
  });
});

describe('resolveFeatureFlag', () => {
  it('is on when the global flag is enabled, regardless of targeting', () => {
    expect(resolveFeatureFlag({ enabled: true, allowlist: '', rolloutPercentage: undefined })).toBe(
      true
    );
  });

  it('is off when disabled with no targeting configured', () => {
    expect(
      resolveFeatureFlag({
        enabled: false,
        allowlist: '',
        rolloutPercentage: undefined,
        walletAddress: ADDR_A,
      })
    ).toBe(false);
  });

  it('is on for an allowlisted wallet even while globally disabled', () => {
    expect(
      resolveFeatureFlag({
        enabled: false,
        allowlist: ADDR_A,
        walletAddress: ADDR_A,
      })
    ).toBe(true);
  });

  it('accepts a pre-parsed allowlist array', () => {
    expect(
      resolveFeatureFlag({
        enabled: false,
        allowlist: [ADDR_A],
        walletAddress: ADDR_A,
      })
    ).toBe(true);
  });

  it('is off for a non-allowlisted wallet while globally disabled and no rollout is set', () => {
    expect(
      resolveFeatureFlag({
        enabled: false,
        allowlist: ADDR_A,
        walletAddress: ADDR_B,
      })
    ).toBe(false);
  });

  it('is on for a wallet inside the rollout percentage even while globally disabled', () => {
    expect(
      resolveFeatureFlag({
        enabled: false,
        rolloutPercentage: 100,
        walletAddress: ADDR_A,
      })
    ).toBe(true);
  });

  it('is off with no wallet connected and the global flag disabled, regardless of rollout', () => {
    expect(
      resolveFeatureFlag({
        enabled: false,
        rolloutPercentage: 100,
        allowlist: ADDR_A,
        walletAddress: undefined,
      })
    ).toBe(false);
  });
});
