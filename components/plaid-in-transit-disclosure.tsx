"use client"

import { userUsesFullE2eeTransactions } from "@/lib/privacy-tier"

type Props = {
  privacyTier: string | null | undefined
  variant?: "banner" | "compact"
}

export function PlaidInTransitDisclosure({ privacyTier, variant = "banner" }: Props) {
  const fullE2ee = userUsesFullE2eeTransactions(privacyTier)
  const shell =
    variant === "compact"
      ? "rounded-lg border border-[#333] bg-[#1A1A1A] px-3 py-2 text-xs text-muted-foreground"
      : "rounded-xl border border-[#F7931A]/30 bg-[#F7931A]/5 px-4 py-3 text-sm text-muted-foreground"

  return (
    <div className={shell} data-testid="plaid-in-transit-disclosure">
      <p className="text-foreground font-medium text-sm mb-1">Plaid in-transit disclosure</p>
      <p>
        When you connect a bank, Plaid sends transaction data to BitBudget&apos;s servers in{" "}
        <strong className="text-foreground">cleartext over TLS</strong> while we process the sync.
        {fullE2ee ? (
          <>
            {" "}
            With Full End-to-End Encryption enabled, BitBudget seals that data to your public key in
            memory and <strong className="text-foreground">never stores Plaid cleartext on disk</strong>.
          </>
        ) : (
          <>
            {" "}
            Under Standard Privacy, amounts and dates may be stored in server-readable form after import
            according to your tier settings.
          </>
        )}
      </p>
    </div>
  )
}