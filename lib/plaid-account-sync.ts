/**
 * Plaid transaction ingest helper (shared by webhook and tests).
 * For full_e2ee users, cleartext from Plaid is encrypted in memory and never written to disk.
 */

import { prisma } from "@/lib/db"
import { matchEnvelope } from "@/lib/envelope-matcher"
import { routeTransaction, type ParsedTransactionForRoute } from "@/lib/confidence-router"
import { Prisma } from "@prisma/client"

export type PlaidSyncAddedTxn = {
  transaction_id: string
  name?: string | null
  merchant_name?: string | null
  amount: number
  date: string
  personal_finance_category?: { primary?: string } | null
}

export async function ingestPlaidAddedTransaction(
  userId: string,
  txn: PlaidSyncAddedTxn,
): Promise<"processed" | "duplicate" | "routed"> {
  let claimId: string
  try {
    const row = await prisma.plaidImportedTransaction.create({
      data: {
        userId,
        plaidTransactionId: txn.transaction_id,
      },
      select: { id: true },
    })
    claimId = row.id
  } catch (e) {
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      e.code === "P2002"
    ) {
      return "duplicate"
    }
    throw e
  }

  try {
    const envelopeMatch = await matchEnvelope(
      userId,
      txn.name || txn.merchant_name || "Unknown",
      txn.personal_finance_category?.primary,
    )

    const parsed: ParsedTransactionForRoute = {
      payee: txn.merchant_name || txn.name || "Unknown",
      amount: Math.abs(txn.amount),
      date: new Date(txn.date),
      source: "plaid",
      suggestedEnvelopeId: envelopeMatch?.envelopeId ?? null,
      confidence: envelopeMatch?.confidence ?? 0.3,
      rawInput: JSON.stringify({
        plaid_transaction_id: txn.transaction_id,
        category: txn.personal_finance_category,
      }),
    }

    await routeTransaction(userId, parsed)
    return "routed"
  } catch (routeErr) {
    await prisma.plaidImportedTransaction.delete({
      where: { id: claimId },
    })
    throw routeErr
  }
}