# Feature flags reference

The frontend uses a small set of public environment flags to gate optional product areas. The current defaults come from [src/constants.ts](../src/constants.ts) and are parsed from the environment in [src/lib/env.ts](../src/lib/env.ts).

## Flag summary

| Flag                                 | Default   | What it gates                                                                                      | Notes                                                                                                                               |
| ------------------------------------ | --------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_INSURANCE_POOL_ENABLED` | `false`   | The insurance-pool widget on the LP dashboard. The panel is only rendered when the flag is `true`. | This is a boolean flag; any value other than `true` is treated as disabled.                                                         |
| `NEXT_PUBLIC_ORACLE_ENABLED`         | `false`   | The Oracle badge component in the UI. When disabled, the badge is not rendered at all.             | This flag is read directly in [src/components/OracleBadge.tsx](../src/components/OracleBadge.tsx).                                  |
| `NEXT_PUBLIC_NFT_ENABLED`            | `false`   | The NFT card shown on invoice detail pages via [app/i/[id]/page.tsx](../app/i/[id]/page.tsx).      | The flag only controls display; NFT-related metadata configuration still comes from the related env vars below.                     |
| `NEXT_PUBLIC_STELLAR_NETWORK`        | `testnet` | Network-specific defaults and testnet-oriented flows.                                              | This is not a boolean flag, but it is the main switch for local/testnet development. The current code assumes `testnet` by default. |

## Canary cohort targeting (#695)

The boolean flags above are a global on/off switch. For a risk-sensitive feature — the insurance pool UI being the first to adopt this — a bug should affect a small cohort before it affects everyone. [src/lib/featureFlagTargeting.ts](../src/lib/featureFlagTargeting.ts) adds two additive targeting modes on top of each `*_ENABLED` flag:

| Variable pattern                        | Format                                     | Behavior                                                                                                                                                                                                       |
| --------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_<FLAG>_ROLLOUT_PERCENTAGE` | integer `0`-`100`                          | A connected wallet address is deterministically hashed into a stable bucket in `[0, 100)`. If the bucket is below this percentage, the flag resolves "on" for that wallet — even while `<FLAG>_ENABLED=false`. |
| `NEXT_PUBLIC_<FLAG>_ALLOWLIST`          | comma-separated Stellar addresses (`G...`) | A wallet in the list always sees the feature, regardless of the rollout percentage.                                                                                                                            |

Currently defined for all three flags: `NEXT_PUBLIC_INSURANCE_POOL_ROLLOUT_PERCENTAGE` / `NEXT_PUBLIC_INSURANCE_POOL_ALLOWLIST`, `NEXT_PUBLIC_ORACLE_ROLLOUT_PERCENTAGE` / `NEXT_PUBLIC_ORACLE_ALLOWLIST`, and `NEXT_PUBLIC_NFT_ROLLOUT_PERCENTAGE` / `NEXT_PUBLIC_NFT_ALLOWLIST` (see `.env.local.example`). Only `InsurancePoolPanel`/`LPDashboard` are wired to `resolveFeatureFlag()` today; the Oracle badge and NFT card still read their plain `*_ENABLED` boolean directly and would need the same change to adopt targeting.

**Resolution order** (`resolveFeatureFlag()` in `src/lib/featureFlagTargeting.ts`): the flag is "on" if `enabled` is `true`, OR the wallet address is in the allowlist, OR the wallet's bucket falls under the rollout percentage. With no wallet connected, only the global flag applies — allowlisting and percentage bucketing both require a known address.

**Bucketing** is a deterministic hash (FNV-1a) of the wallet address mod 100, not a random draw — the same wallet always lands in the same bucket, so raising the percentage only ever adds wallets to the cohort, never removes one, and a wallet's in/out state doesn't flicker between page loads.

**Malformed config**: an out-of-range or non-numeric rollout percentage is treated as unset (no percentage-based targeting, not a crash); allowlist entries that aren't valid Stellar addresses are silently dropped by `parseAllowlist()`. Runtime degrading silently is a deliberate fail-safe, not a substitute for catching a malformed value in review — see "Audit coverage" below for CI-level validation of this config.

## Audit coverage (#697)

[`.github/workflows/feature-flag-audit.yml`](../.github/workflows/feature-flag-audit.yml) runs [`scripts/audit-feature-flags.ts`](../scripts/audit-feature-flags.ts) on every PR and posts its output to the job summary. It reports two things:

1. **Flag lifecycle** (pre-existing, informational only): which `NEXT_PUBLIC_*_ENABLED` flags exist, where they're referenced, and whether they look unused, always-on, or always-off. This never fails the run — it's a report, not a gate.
2. **Canary targeting config validation** (added in #697, extends this same script): every `NEXT_PUBLIC_<FLAG>_ROLLOUT_PERCENTAGE` / `NEXT_PUBLIC_<FLAG>_ALLOWLIST` value in `.env.local.example` is checked for correctness:

   - A rollout percentage must be empty (unset) or a plain integer in `0`-`100` — not negative, not over `100`, not fractional, no stray characters.
   - An allowlist must be empty or every comma-separated entry must be a syntactically valid Stellar address (`G` + 55 base32 characters).

   Unlike the lifecycle report, a malformed targeting value is a real correctness bug — someone will get an unintended rollout (or none at all) — so this check gives `scripts/audit-feature-flags.ts` a non-zero exit code when it finds one. The workflow's `continue-on-error: true` still means this never blocks a PR outright, but the failure is real and visible in the job summary and the script's own exit code, not just cosmetic. The pure validation logic lives in [`scripts/lib/validateTargetingConfig.ts`](../scripts/lib/validateTargetingConfig.ts), unit tested in `scripts/lib/__tests__/validateTargetingConfig.test.ts` including a deliberately malformed config as the CI failure case.

Run it locally with `pnpm exec tsx scripts/audit-feature-flags.ts` (or `node --experimental-strip-types scripts/audit-feature-flags.ts`).

## Related NFT configuration

These values do not toggle the feature on their own, but they change how NFT display behaves when `NEXT_PUBLIC_NFT_ENABLED=true`:

| Variable                          | Default       | Purpose                                                 |
| --------------------------------- | ------------- | ------------------------------------------------------- |
| `NEXT_PUBLIC_NFT_CONTRACT_ID`     | `CONTRACT_ID` | Optional override for the NFT contract address.         |
| `NEXT_PUBLIC_NFT_METADATA_METHOD` | `token_uri`   | The read method used to resolve NFT metadata.           |
| `NEXT_PUBLIC_NFT_EVENT_HINTS`     | empty         | Optional event hints used to improve NFT event parsing. |

## Current behavior and interactions

- The insurance-pool and NFT experiences are fully opt-in. They are hidden by default unless the matching flag is set to `true`.
- The Oracle badge is also opt-in and remains inert when the flag is off.
- For local development, keep `NEXT_PUBLIC_STELLAR_NETWORK=testnet` unless you are intentionally validating a public-network build. That also keeps the default Stellar RPC URLs and testnet token IDs aligned with the rest of the app.
- These flags are all client-visible environment values, so they should be set in `.env.local` for local development and in the deployment environment for preview/production.
