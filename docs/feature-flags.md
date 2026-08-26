# Feature flags reference

The frontend uses a small set of public environment flags to gate optional product areas. The current defaults come from [src/constants.ts](../src/constants.ts) and are parsed from the environment in [src/lib/env.ts](../src/lib/env.ts).

## Flag summary

| Flag                                 | Default   | What it gates                                                                                      | Notes                                                                                                                               |
| ------------------------------------ | --------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_INSURANCE_POOL_ENABLED` | `false`   | The insurance-pool widget on the LP dashboard. The panel is only rendered when the flag is `true`. | This is a boolean flag; any value other than `true` is treated as disabled.                                                         |
| `NEXT_PUBLIC_ORACLE_ENABLED`         | `false`   | The Oracle badge component in the UI. When disabled, the badge is not rendered at all.             | This flag is read directly in [src/components/OracleBadge.tsx](../src/components/OracleBadge.tsx).                                  |
| `NEXT_PUBLIC_NFT_ENABLED`            | `false`   | The NFT card shown on invoice detail pages via [app/i/[id]/page.tsx](../app/i/[id]/page.tsx).      | The flag only controls display; NFT-related metadata configuration still comes from the related env vars below.                     |
| `NEXT_PUBLIC_STELLAR_NETWORK`        | `testnet` | Network-specific defaults and testnet-oriented flows.                                              | This is not a boolean flag, but it is the main switch for local/testnet development. The current code assumes `testnet` by default. |

## Mainnet go-live decisions (#696)

`NEXT_PUBLIC_INSURANCE_POOL_ENABLED`, `NEXT_PUBLIC_ORACLE_ENABLED`, and `NEXT_PUBLIC_NFT_ENABLED` all currently default to `false`. That default cannot stay an indefinite non-decision — each flag needs an explicit go/no-go call, made jointly with the contract side, not just a frontend documentation exercise.

**Cross-repo dependency and its limit**: each flag gates a UI surface backed by a specific Soroban module (insurance pool, oracle registry, NFT), and none of them should launch ahead of that module's own audit sign-off. That sign-off is tracked on the contract side's audit-readiness dashboard ([`Invoice-Liquidity-Network/ILN-Contracts`](https://github.com/Invoice-Liquidity-Network/ILN-Contracts) Issue 40). **This document could not query that dashboard directly** — the repository was not reachable from this environment at the time this was written (private, or the fork used for this work doesn't include it). Every recommendation below is therefore the conservative default a frontend-only review can responsibly make, not a substitute for the contract team's actual sign-off. **Before changing any of these from "disabled" to "enabled," a maintainer with access to Issue 40 must confirm the corresponding module's audit status and update this section accordingly** — do not treat the absence of a documented "failed audit" as evidence of a passed one.

| Flag                                 | Readiness criteria (contract side)                                                                                                          | Recommendation                                      | Reasoning                                                                                                                                                                                                                                            |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_INSURANCE_POOL_ENABLED` | Insurance pool module has a completed, passing audit recorded on the ILN-Contracts audit-readiness dashboard (Issue 40).                    | Disabled — indefinitely, pending audit confirmation | This UI moves user funds into a pool contract (`depositPremium` in `InsurancePoolPanel`). No audit status could be confirmed from this repo, and a financial contract without a confirmed audit does not get a launch date, planned or otherwise.    |
| `NEXT_PUBLIC_ORACLE_ENABLED`         | Oracle registry module audit complete, **and** the live price feed source has been verified against mainnet data (not just contract logic). | Disabled — indefinitely, pending audit confirmation | Lower blast radius than the insurance pool (display-only badge, no funds movement), but still surfaces contract-sourced data to users; a bad oracle read presented as authoritative is a trust problem even without a direct financial loss.         |
| `NEXT_PUBLIC_NFT_ENABLED`            | NFT module audit complete, **and** `NEXT_PUBLIC_NFT_CONTRACT_ID` is set to a verified mainnet contract (see the mainnet cutover checklist). | Disabled — indefinitely, pending audit confirmation | Read-only display surface (invoice NFT card) with the smallest blast radius of the three, but it still renders contract-sourced metadata to users and shouldn't launch against an unaudited contract just because the failure mode is more cosmetic. |

None of these are "disabled with a planned date" — a calendar date implies the audit timeline is known, which it isn't from this vantage point. Once a maintainer confirms a module's audit against Issue 40, update its row to `Enabled` (or `Disabled — planned <date>` if the audit passed but launch is intentionally deferred) and record the audit reference (issue/PR link, sign-off date) directly in this table.

**Recommended launch path once a flag does clear its audit**: use the canary targeting from the section below rather than flipping `*_ENABLED` straight to `true` for every wallet at once — start with `NEXT_PUBLIC_<FLAG>_ALLOWLIST` set to a small set of internal/team wallets, then move to a `NEXT_PUBLIC_<FLAG>_ROLLOUT_PERCENTAGE` ramp (e.g. 5% → 25% → 100%) before setting `*_ENABLED=true` and removing the flag per the lifecycle policy in [CONTRIBUTING.md § Feature Flag Lifecycle](../CONTRIBUTING.md#feature-flag-lifecycle). This is exactly the scenario the targeting system in #695 exists for — a contract bug that only shows up under real usage affects a small cohort first, audit or no audit.

This complements, and does not replace, the launch defaults already recorded in [docs/mainnet-deployment-runbook.md § 5](mainnet-deployment-runbook.md#5-feature-flag-cutover-defaults) — that section is the pre-cutover checklist item ("flag defaults reviewed and signed off"); this section is the actual sign-off record it points at.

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
