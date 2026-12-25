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
            With Full End-to-End Encryption enabled, that data is encrypted to your public key for
            storage in encrypted transaction tables — not kept as readable payee or amount columns on
            the server.
          </>
        ) : (
          <>
            {" "}
            Under Standard Privacy, imported amounts and dates may remain server-readable after sync
            so automated server features can run.
          </>
        )}
      </p>
    </div>
  )
}