import { prisma } from "@/lib/db"
import { PRIVACY_TIER_FULL_E2EE, type PrivacyTier, isPrivacyTier } from "@/lib/privacy-tier"

export class PrivacyTierMigrationRequiredError extends Error {
  readonly code = "PRIVACY_TIER_MIGRATION_REQUIRED" as const
  constructor() {
    super(
      "Changing privacy tier requires an empty transaction history or a dedicated migration flow",
    )
    this.name = "PrivacyTierMigrationRequiredError"
  }
}

export async function countUserTransactionFootprint(userId: string): Promise<number> {
  const [tx, pending, encTx, encPending] = await Promise.all([
    prisma.transaction.count({ where: { userId } }),
    prisma.pendingTransaction.count({ where: { userId } }),
    prisma.encryptedTransaction.count({ where: { userId } }),
    prisma.encryptedPendingTransaction.count({ where: { userId } }),
  ])
  return tx + pending + encTx + encPending
}

export async function assertPrivacyTierChangeAllowed(
  userId: string,
  currentTier: string | null | undefined,
  nextTier: unknown,
): Promise<PrivacyTier | null> {
  if (nextTier === undefined) return null
  if (!isPrivacyTier(nextTier)) {
    throw new Error("Invalid privacyTier")
  }
  if (nextTier === currentTier) return nextTier
  const footprint = await countUserTransactionFootprint(userId)
  if (footprint > 0) {
    throw new PrivacyTierMigrationRequiredError()
  }
  if (nextTier === PRIVACY_TIER_FULL_E2EE) return nextTier
  return nextTier
}