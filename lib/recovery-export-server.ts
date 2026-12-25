import { prisma } from "@/lib/db"
import {
  type RecoveryExportCategory,
  RECOVERY_EXPORT_CATEGORIES,
} from "@/lib/recovery-export-categories"
import {
  computeRecoveryBundleChecksum,
  type RecoveryBundleData,
  type RecoveryBundleEnvelope,
} from "@/lib/recovery-export"
import { assertRecoveryExportContainsNoSecrets } from "@/lib/recovery-export-opsec"
import { userUsesFullE2eeTransactions } from "@/lib/privacy-tier"

function jsonSafe<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_key, v) => {
      if (typeof v === "bigint") return v.toString()
      return v
    }),
  ) as T
}

function countCategoryRows(
  category: RecoveryExportCategory,
  data: RecoveryBundleData,
): number {
  switch (category) {
    case "transactions":
      return data.transactions?.length ?? 0
    case "pending_transactions":
      return data.pending_transactions?.length ?? 0
    case "budgeting": {
      const b = data.budgeting
      if (!b) return 0
      return (
        b.envelopes.length +
        b.tags.length +
        b.recurringTransactions.length +
        b.savingsGoals.length +
        b.envelopeFundingBatches.length +
        b.recurringFundingRules.length
      )
    }
    case "aliases_shortcuts": {
      const a = data.aliases_shortcuts
      if (!a) return 0
      return a.payeeDisplayAliases.length + a.transactionShortcuts.length
    }
    case "runway": {
      const r = data.runway
      if (!r) return 0
      return (
        (r.runwayPlan ? 1 : 0) +
        r.btcLoans.length +
        r.pendingBtcSales.length +
        r.runwayJournalEntries.length
      )
    }
    case "connected_banks":
      return data.connected_banks?.plaidItems.length ?? 0
    default:
      return 0
  }
}

export async function buildRecoveryBundleForUser(args: {
  userId: string
  categories: RecoveryExportCategory[]
}): Promise<RecoveryBundleEnvelope> {
  const user = await prisma.user.findUnique({
    where: { id: args.userId },
    select: { privacyTier: true },
  })
  if (!user) throw new Error("User not found")

  const privacyTier = user.privacyTier ?? "standard"
  const fullE2ee = userUsesFullE2eeTransactions(privacyTier)
  const data: RecoveryBundleData = {}
  const selected = new Set(args.categories)

  if (selected.has("transactions")) {
    if (fullE2ee) {
      data.transactions = jsonSafe(
        await prisma.encryptedTransaction.findMany({
          where: { userId: args.userId },
          orderBy: { updatedAt: "desc" },
        }),
      )
    } else {
      data.transactions = jsonSafe(
        await prisma.transaction.findMany({
          where: { userId: args.userId },
          orderBy: { updatedAt: "desc" },
        }),
      )
    }
  }

  if (selected.has("pending_transactions")) {
    if (fullE2ee) {
      data.pending_transactions = jsonSafe(
        await prisma.encryptedPendingTransaction.findMany({
          where: { userId: args.userId },
          orderBy: { createdAt: "desc" },
        }),
      )
    } else {
      data.pending_transactions = jsonSafe(
        await prisma.pendingTransaction.findMany({
          where: { userId: args.userId },
          orderBy: { createdAt: "desc" },
        }),
      )
    }
  }

  if (selected.has("budgeting")) {
    const [envelopes, tags, recurringTransactions, savingsGoals, envelopeFundingBatches, recurringFundingRules] =
      await Promise.all([
        prisma.envelope.findMany({ where: { userId: args.userId }, orderBy: { createdAt: "asc" } }),
        prisma.tag.findMany({ where: { userId: args.userId }, orderBy: { name: "asc" } }),
        prisma.recurringTransaction.findMany({
          where: { userId: args.userId },
          orderBy: { createdAt: "asc" },
        }),
        prisma.savingsGoal.findMany({ where: { userId: args.userId }, orderBy: { periodKey: "asc" } }),
        prisma.envelopeFundingBatch.findMany({
          where: { userId: args.userId },
          orderBy: { createdAt: "desc" },
        }),
        prisma.recurringFundingRule.findMany({
          where: { userId: args.userId },
          orderBy: { createdAt: "asc" },
        }),
      ])
    data.budgeting = jsonSafe({
      envelopes,
      tags,
      recurringTransactions,
      savingsGoals,
      envelopeFundingBatches,
      recurringFundingRules,
    })
  }

  if (selected.has("aliases_shortcuts")) {
    const [payeeDisplayAliases, transactionShortcuts] = await Promise.all([
      prisma.payeeDisplayAlias.findMany({
        where: { userId: args.userId },
        orderBy: { updatedAt: "desc" },
      }),
      prisma.transactionShortcut.findMany({
        where: { userId: args.userId },
        orderBy: { createdAt: "desc" },
      }),
    ])
    data.aliases_shortcuts = jsonSafe({ payeeDisplayAliases, transactionShortcuts })
  }

  if (selected.has("runway")) {
    const [runwayPlan, btcLoans, pendingBtcSales, runwayJournalEntries] = await Promise.all([
      prisma.runwayPlan.findUnique({ where: { userId: args.userId } }),
      prisma.btcLoan.findMany({ where: { userId: args.userId }, orderBy: { createdAt: "asc" } }),
      prisma.pendingBtcSale.findMany({ where: { userId: args.userId }, orderBy: { createdAt: "desc" } }),
      prisma.runwayJournalEntry.findMany({
        where: { userId: args.userId },
        orderBy: { monthKey: "desc" },
      }),
    ])
    data.runway = jsonSafe({ runwayPlan, btcLoans, pendingBtcSales, runwayJournalEntries })
  }

  if (selected.has("connected_banks")) {
    const rows = await prisma.plaidItem.findMany({
      where: { userId: args.userId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        plaidItemId: true,
        institutionName: true,
        consentTimestamp: true,
        createdAt: true,
        accounts: {
          select: {
            id: true,
            accountName: true,
            mask: true,
            type: true,
          },
        },
      },
    })
    const plaidItems = rows.map((item) => ({
      id: item.id,
      plaidItemId: item.plaidItemId,
      institutionName: item.institutionName,
      consentTimestamp: item.consentTimestamp,
      createdAt: item.createdAt,
      accounts: item.accounts.map((account) => ({
        id: account.id,
        accountName: account.accountName,
        mask: account.mask,
        type: account.type,
      })),
    }))
    data.connected_banks = jsonSafe({ plaidItems })
  }

  const orderedCategories = RECOVERY_EXPORT_CATEGORIES.filter((c) => selected.has(c))
  const counts: Partial<Record<RecoveryExportCategory, number>> = {}
  for (const category of orderedCategories) {
    counts[category] = countCategoryRows(category, data)
  }

  const exportedAt = new Date().toISOString()
  const base = {
    formatVersion: 1 as const,
    privacyTier,
    exportedAt,
    categories: orderedCategories,
    counts,
    data,
  }
  const checksum = await computeRecoveryBundleChecksum(base)
  const envelope: RecoveryBundleEnvelope = { ...base, checksum }

  assertRecoveryExportContainsNoSecrets(JSON.stringify(envelope))
  return envelope
}