/**
 * Plaid transaction ingest helper (shared by webhook and tests).
 */

import { matchEnvelope } from "@/lib/envelope-matcher"
import { routeTransaction } from "@/lib/confidence-router"
import {
  claimPlaidImportedTransaction,
  releasePlaidImportedTransactionClaim,
} from "@/lib/plaid-import-dedupe"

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
  const claimed = await claimPlaidImportedTransaction(userId, txn.transaction_id)
  if (!claimed) return "duplicate"

  try {
    const envelopeMatch = await matchEnvelope(
      userId,
      txn.name || txn.merchant_name || "Unknown",
      txn.personal_finance_category?.primary,
    )

    await routeTransaction(userId, {
      payee: txn.merchant_name || txn.name || "Unknown",
      amount: Math.abs(txn.amount),
      date: new Date(txn.date),
      source: "plaid",
      suggestedEnvelopeId: envelopeMatch?.envelopeId ?? null,
      confidence: envelopeMatch?.confidence ?? 0.3,
      category: txn.personal_finance_category?.primary ?? null,
      plaidTransactionId: txn.transaction_id,
    })
    return "routed"
  } catch (err) {
    await releasePlaidImportedTransactionClaim(userId, txn.transaction_id)
    throw err
  }
}