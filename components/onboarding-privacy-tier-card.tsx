"use client"

import { useEffect } from "react"
import { isFullE2eeFeatureEnabledClient } from "@/lib/full-e2ee-feature-client"
import {
  PRIVACY_TIER_FULL_E2EE,
  PRIVACY_TIER_STANDARD,
  PRIVACY_TIER_LABELS,
  type PrivacyTier,
} from "@/lib/privacy-tier"

type Props = {
  value: PrivacyTier
  onChange: (tier: PrivacyTier) => void
  disabled?: boolean
  /** From GET /api/user/settings `fullE2eeFeatureEnabled` when available. */
  fullE2eeFeatureEnabled?: boolean | null
}

export function OnboardingPrivacyTierCard({
  value,
  onChange,
  disabled,
  fullE2eeFeatureEnabled,
}: Props) {
  const showFullE2ee =
    fullE2eeFeatureEnabled === true ||
    (fullE2eeFeatureEnabled !== false && isFullE2eeFeatureEnabledClient())
  const options: PrivacyTier[] = showFullE2ee
    ? [PRIVACY_TIER_STANDARD, PRIVACY_TIER_FULL_E2EE]
    : [PRIVACY_TIER_STANDARD]

  useEffect(() => {
    if (!showFullE2ee && value === PRIVACY_TIER_FULL_E2EE) {
      onChange(PRIVACY_TIER_STANDARD)
    }
  }, [showFullE2ee, value, onChange])
  return (
    <div className="space-y-3 rounded-lg border border-border bg-card p-4">
      <div>
        <h3 className="text-sm font-semibold">Privacy level</h3>
        <p className="text-muted-foreground mt-1 text-xs">
          Choose how much transaction detail our servers can read. You can change this later in
          Settings.
        </p>
      </div>
      <div className="space-y-2">
        {options.map((tier) => {
          const meta = PRIVACY_TIER_LABELS[tier]
          const selected = value === tier
          return (
            <button
              key={tier}
              type="button"
              disabled={disabled}
              onClick={() => onChange(tier)}
              className={`w-full rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                selected
                  ? "border-primary bg-primary/5"
                  : "border-border hover:border-primary/40"
              }`}
            >
              <div className="font-medium">{meta.title}</div>
              <div className="text-muted-foreground mt-1 text-xs leading-relaxed">{meta.summary}</div>
            </button>
          )
        })}
      </div>
    </div>
  )
}