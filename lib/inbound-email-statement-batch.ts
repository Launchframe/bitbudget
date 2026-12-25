import { prisma } from "@/lib/db"
import { encryptFieldForUser } from "@/lib/server-encrypt"
import { sealJsonForUser } from "@/lib/transaction-tier-router"
import type { StatementParseResult } from "@/lib/statement-csv"

export class StatementBatchSealError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "StatementBatchSealError"
  }
}

export async function createSealedEmailStatementBatch(args: {
  userId: string
  publicKeyHex: string
  result: StatementParseResult
}) {
  const { result, userId, publicKeyHex } = args
  const dates = result.transactions.map((t) => t.date).sort()

  let institutionEnc: string | null = null
  if (result.institutionName != null) {
    institutionEnc = encryptFieldForUser(result.institutionName, publicKeyHex)
    if (!institutionEnc) {
      throw new StatementBatchSealError(
        "Complete security setup before forwarding statement attachments.",
      )
    }
  }

  let sealedTransactions: string
  try {
    sealedTransactions = sealJsonForUser(publicKeyHex, result.transactions)
  } catch {
    throw new StatementBatchSealError(
      "Could not seal statement transactions. Complete security setup and try again.",
    )
  }

  await prisma.pendingStatementBatch.create({
    data: {
      userId,
      source: "email_statement",
      institutionName: institutionEnc,
      format: result.format,
      transactions: sealedTransactions as unknown as never,
      dateFrom: dates[0] ?? null,
      dateTo: dates[dates.length - 1] ?? null,
      transactionCount: result.transactions.length,
    },
  })

  return { transactionCount: result.transactions.length }
}