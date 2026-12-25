import { NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { isPrivacyTier } from "@/lib/privacy-tier"

export const PRIVACY_TIER_FLIP_BLOCKED_MESSAGE =
  "Privacy tier cannot be changed from Settings after you have transactions. Use the in-app migration flow when available, or contact support."

export const USER_TRANSACTION_FOOTPRINT_COUNT_SELECT = {
  transactions: true,
  pendingTransactions: true,
  encryptedTransactions: true,
  encryptedPendingTransactions: true,
} as const

export type TransactionFootprintCounts = {
  transactions: number
  pendingTransactions: number
  encryptedTransactions: number
  encryptedPendingTransactions: number
}

export function transactionFootprintTotal(counts: TransactionFootprintCounts): number {
  return (
    counts.transactions +
    counts.pendingTransactions +
    counts.encryptedTransactions +
    counts.encryptedPendingTransactions
  )
}

/** Returns a 4xx/409 response when `requestedTier` must not be applied, or null when allowed. */
export async function privacyTierChangeBlockedResponse(
  userId: string,
  requestedTier: unknown,
): Promise<NextResponse | null> {
  if (!isPrivacyTier(requestedTier)) {
    return NextResponse.json({ error: "Invalid privacyTier" }, { status: 400 })
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      privacyTier: true,
      _count: { select: USER_TRANSACTION_FOOTPRINT_COUNT_SELECT },
    },
  })

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  if (requestedTier === user.privacyTier) {
    return null
  }

  if (transactionFootprintTotal(user._count) > 0) {
    return NextResponse.json({ error: PRIVACY_TIER_FLIP_BLOCKED_MESSAGE }, { status: 409 })
  }

  return null
}

/** @deprecated name — use privacyTierChangeBlockedResponse */
export const privacyTierPutBlockedResponse = privacyTierChangeBlockedResponse