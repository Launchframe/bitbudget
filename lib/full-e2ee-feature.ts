import { PRIVACY_TIER_FULL_E2EE, type PrivacyTier } from "@/lib/privacy-tier"

function allowlistEmails(): Set<string> {
  const raw = process.env.FULL_E2EE_ALLOWLIST_EMAILS?.trim()
  if (!raw) return new Set()
  return new Set(
    raw
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  )
}

/** Stage 2 gate: Full E2EE tier selectable only when enabled for this deployment/user. */
export function isFullE2eeFeatureEnabledForUser(email: string | null | undefined): boolean {
  if (process.env.NEXT_PUBLIC_FULL_E2EE_ENABLED === "true") return true
  if (process.env.NODE_ENV !== "production") return true
  if (!email) return false
  return allowlistEmails().has(email.toLowerCase())
}

export function assertFullE2eeTierAllowedForUser(
  email: string | null | undefined,
  requestedTier: PrivacyTier,
): void {
  if (requestedTier !== PRIVACY_TIER_FULL_E2EE) return
  if (!isFullE2eeFeatureEnabledForUser(email)) {
    throw new FullE2eeFeatureDisabledError()
  }
}

export class FullE2eeFeatureDisabledError extends Error {
  readonly code = "FULL_E2EE_FEATURE_DISABLED" as const
  constructor() {
    super("Full end-to-end encryption is not enabled for this account")
    this.name = "FullE2eeFeatureDisabledError"
  }
}