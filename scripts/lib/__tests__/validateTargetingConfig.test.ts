import { describe, it, expect } from 'vitest';
import {
  validateRolloutPercentage,
  validateAllowlist,
  auditTargetingEntries,
} from '../validateTargetingConfig';

// Syntactically valid-looking Stellar public keys (56 chars, 'G' + base32).
const VALID_ADDR_A = 'GBIPW5ELSZAHOV4DKRY7GNU3CJQX6FMT2BIPW5ELSZAHOV4DKRY7GNU3';
const VALID_ADDR_B = 'GCJQX6FMT2BIPW5ELSZAHOV4DKRY7GNU3CJQX6FMT2BIPW5ELSZAHOV4';

describe('validateRolloutPercentage', () => {
  it('treats unset/empty as valid', () => {
    expect(validateRolloutPercentage(undefined)).toEqual({ valid: true });
    expect(validateRolloutPercentage('')).toEqual({ valid: true });
    expect(validateRolloutPercentage('   ')).toEqual({ valid: true });
  });

  it('accepts a plain integer in range', () => {
    expect(validateRolloutPercentage('25')).toEqual({ valid: true });
  });

  it('accepts the boundary values 0 and 100', () => {
    expect(validateRolloutPercentage('0').valid).toBe(true);
    expect(validateRolloutPercentage('100').valid).toBe(true);
  });

  it('rejects a percentage over 100', () => {
    const result = validateRolloutPercentage('150');
    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/out of range/);
  });

  it('rejects a negative percentage', () => {
    const result = validateRolloutPercentage('-5');
    expect(result.valid).toBe(false);
  });

  it('rejects a fractional percentage', () => {
    const result = validateRolloutPercentage('42.5');
    expect(result.valid).toBe(false);
  });

  it('rejects a non-numeric value', () => {
    const result = validateRolloutPercentage('fifty');
    expect(result.valid).toBe(false);
  });

  it('rejects a value with trailing garbage', () => {
    const result = validateRolloutPercentage('50%');
    expect(result.valid).toBe(false);
  });
});

describe('validateAllowlist', () => {
  it('treats unset/empty as valid', () => {
    expect(validateAllowlist(undefined)).toEqual({ valid: true, invalidEntries: [] });
    expect(validateAllowlist('')).toEqual({ valid: true, invalidEntries: [] });
  });

  it('accepts a single valid address', () => {
    expect(validateAllowlist(VALID_ADDR_A)).toEqual({ valid: true, invalidEntries: [] });
  });

  it('accepts multiple valid, comma-separated addresses', () => {
    expect(validateAllowlist(`${VALID_ADDR_A},${VALID_ADDR_B}`)).toEqual({
      valid: true,
      invalidEntries: [],
    });
  });

  it('flags a malformed address', () => {
    const result = validateAllowlist('not-an-address');
    expect(result.valid).toBe(false);
    expect(result.invalidEntries).toEqual(['not-an-address']);
  });

  it('flags only the malformed entries in a mixed list', () => {
    const result = validateAllowlist(`${VALID_ADDR_A},not-an-address,${VALID_ADDR_B}`);
    expect(result.valid).toBe(false);
    expect(result.invalidEntries).toEqual(['not-an-address']);
  });

  it('flags every malformed entry when there is more than one', () => {
    const result = validateAllowlist('bad-one,bad-two');
    expect(result.valid).toBe(false);
    expect(result.invalidEntries).toEqual(['bad-one', 'bad-two']);
  });

  it('is tolerant of surrounding whitespace and trailing commas', () => {
    expect(validateAllowlist(`  ${VALID_ADDR_A} , ${VALID_ADDR_B} , `)).toEqual({
      valid: true,
      invalidEntries: [],
    });
  });
});

describe('auditTargetingEntries', () => {
  it('reports no issues for a fully valid config', () => {
    const issues = auditTargetingEntries({
      NEXT_PUBLIC_INSURANCE_POOL_ROLLOUT_PERCENTAGE: '10',
      NEXT_PUBLIC_INSURANCE_POOL_ALLOWLIST: VALID_ADDR_A,
      NEXT_PUBLIC_ORACLE_ROLLOUT_PERCENTAGE: '',
      NEXT_PUBLIC_ORACLE_ALLOWLIST: '',
    });
    expect(issues).toEqual([]);
  });

  it('ignores unrelated env vars entirely', () => {
    const issues = auditTargetingEntries({
      NEXT_PUBLIC_INSURANCE_POOL_ENABLED: 'true',
      NEXT_PUBLIC_APP_URL: 'https://app.iln.finance',
      NEXT_PUBLIC_SOME_OTHER_FLAG_ENABLED: 'not-a-percentage-at-all',
    });
    expect(issues).toEqual([]);
  });

  // The explicit "CI failure case" (#697 requirement): a deliberately
  // malformed targeting config must be caught and reported, not silently
  // accepted.
  it('CI failure case: reports both an out-of-range percentage and a malformed allowlist address', () => {
    const issues = auditTargetingEntries({
      NEXT_PUBLIC_INSURANCE_POOL_ROLLOUT_PERCENTAGE: '150',
      NEXT_PUBLIC_ORACLE_ALLOWLIST: `${VALID_ADDR_A},not-a-real-stellar-address`,
      NEXT_PUBLIC_NFT_ROLLOUT_PERCENTAGE: '10',
      NEXT_PUBLIC_NFT_ALLOWLIST: VALID_ADDR_B,
    });

    expect(issues).toHaveLength(2);

    const rolloutIssue = issues.find((i) => i.flag === 'INSURANCE_POOL');
    expect(rolloutIssue).toMatchObject({
      variable: 'NEXT_PUBLIC_INSURANCE_POOL_ROLLOUT_PERCENTAGE',
      kind: 'rollout-percentage',
      value: '150',
    });
    expect(rolloutIssue?.reason).toMatch(/out of range/);

    const allowlistIssue = issues.find((i) => i.flag === 'ORACLE');
    expect(allowlistIssue).toMatchObject({
      variable: 'NEXT_PUBLIC_ORACLE_ALLOWLIST',
      kind: 'allowlist',
    });
    expect(allowlistIssue?.reason).toContain('not-a-real-stellar-address');
  });

  it('extracts the correct flag name from the variable', () => {
    const issues = auditTargetingEntries({
      NEXT_PUBLIC_INSURANCE_POOL_ROLLOUT_PERCENTAGE: '999',
    });
    expect(issues[0].flag).toBe('INSURANCE_POOL');
  });
});
