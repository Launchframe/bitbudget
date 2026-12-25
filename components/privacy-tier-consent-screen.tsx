"use client"

import { PRIVACY_TIER_CONSENT_OPTIONS } from "@/lib/privacy-tier-consent-copy"
import type { PrivacyTier } from "@/lib/privacy-tier"

type Props = {
  selectedTier: PrivacyTier
  onSelectTier: (tier: PrivacyTier) => void
  onSubmit: () => void
  submitting: boolean
  errorMessage?: string | null
}

export function PrivacyTierConsentScreen({
  selectedTier,
  onSelectTier,
  onSubmit,
  submitting,
  errorMessage,
}: Props) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
      className="flex w-full max-w-lg flex-col gap-6"
    >
      <div className="text-center">
        <h2 className="text-2xl font-bold text-foreground">Choose your privacy level</h2>
        <p className="text-muted-foreground mt-2 text-sm">
          This choice controls how much transaction detail BitBudget servers can read. Bank linking and
          optional AI features are separate — you can configure those later.
        </p>
      </div>

      <div className="space-y-3" role="radiogroup" aria-label="Privacy tier">
        {PRIVACY_TIER_CONSENT_OPTIONS.map((option) => {
          const selected = selectedTier === option.tier
          return (
            <button
              key={option.tier}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={submitting}
              onClick={() => onSelectTier(option.tier)}
              className={`w-full rounded-xl border px-4 py-4 text-left transition-colors ${
                selected
                  ? "border-[#F7931A] bg-[#F7931A]/10"
                  : "border-[#333] bg-[#0D0D0D] hover:border-[#F7931A]/40"
              }`}
            >
              <div className="font-semibold text-foreground">
                {option.title}
                <span className="text-muted-foreground ml-2 text-sm font-normal">({option.subtitle})</span>
              </div>
              <p className="text-muted-foreground mt-2 text-xs leading-relaxed">{option.tradeOff}</p>
            </button>
          )
        })}
      </div>

      {errorMessage ? (
        <p role="alert" className="text-sm text-red-400">
          {errorMessage}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={submitting}
        className="w-full rounded-xl bg-[#F7931A] py-3 text-sm font-semibold text-[#0D0D0D] transition-colors hover:bg-[#F7931A]/90 disabled:opacity-50"
      >
        {submitting ? "Saving…" : "Continue with this privacy level"}
      </button>
    </form>
  )
}