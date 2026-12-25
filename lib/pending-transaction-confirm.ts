import type { PendingTransaction } from "@prisma/client"
import { prisma } from "@/lib/db"
import { getBtcPriceForDate, usdToSats } from "@/lib/btc-price"
import { CLIENT_PAYLOAD_ENCRYPTION_VERSION } from "@/lib/client-encrypted-payload"
import { resolveSyntheticCreatedAt } from "@/lib/synthetic-created-at"
import {
  generateRandomTransactionId,
  isRandomTransactionId,
  validateTransactionEncryptedPayload,
} from "@/lib/transaction-record-crypto"
import { guardUserPlaintextTransactionWrite } from "@/lib/transaction-tier-router"

export type ConfirmPendingOverrides = {
  envelopeId?: string
  payee?: string
  amount?: number
  date?: Date
  notes?: string | null
  tags?: string[]
  /** Pre-fetched BTC/USD price for the transaction date. Pass this to avoid
   *  holding the DB transaction connection open during a price cache lookup. */
  btcPrice?: number | null
}

export type ConfirmedPendingTransaction = {
  id: string
  date: string
  payee: string
  amount: number
  type: string
  envelopeId: string
  tags: string[]
  notes: string | null
  satsAmount: number | null
  recurringId: string | null
}

export type ConfirmedEncryptedPendingTransaction = {
  id: string
  encryptedPayload: string
  encryptionVersion: number
  createdAt: string
  updatedAt: string
}

export type EncryptedPendingConfirmBody = {
  /** Pending row id to remove */
  id: string
  encryptedPayload: string
  encryptionVersion: number
  /** Optional encrypted transaction row id */
  transactionId?: string
}

function parseTagsJson(raw: string): string[] {
  try {
    const p = JSON.parse(raw) as unknown
    return Array.isArray(p) && p.every((x) => typeof x === "string") ? p : []
  } catch {
    return []
  }
}

function resolveConfirmFields(
  pending: PendingTransaction,
  overrides: ConfirmPendingOverrides,
): {
  finalPayee: string
  finalDate: Date
  finalAmount: number
  finalNotes: string | null
  finalTags: string
} {
  const finalPayee =
    typeof overrides.payee === "string" && overrides.payee.trim()
      ? overrides.payee.trim()
      : pending.payee
  const finalDate =
    overrides.date instanceof Date && !Number.isNaN(overrides.date.getTime())
      ? overrides.date
      : pending.date
  const finalAmount =
    typeof overrides.amount === "number" &&
    Number.isFinite(overrides.amount) &&
    overrides.amount > 0
      ? overrides.amount
      : Math.abs(pending.amount)
  const finalNotes =
    overrides.notes === null
      ? null
      : typeof overrides.notes === "string"
        ? overrides.notes
        : pending.notes
  const finalTags =
    Array.isArray(overrides.tags) && overrides.tags.every((tag) => typeof tag === "string")
      ? JSON.stringify(overrides.tags.filter((tag) => tag.trim().length > 0))
      : (pending.tags ?? "[]")

  return { finalPayee, finalDate, finalAmount, finalNotes, finalTags }
}

/**
 * Atomically removes an encrypted pending row and creates an encrypted transaction.
 */
export async function confirmEncryptedPendingTransactionAtomic(
  userId: string,
  pendingId: string,
  body: EncryptedPendingConfirmBody,
): Promise<ConfirmedEncryptedPendingTransaction | null> {
  if (!validateTransactionEncryptedPayload(body.encryptedPayload)) {
    throw new Error("Invalid encryptedPayload")
  }
  if (body.encryptionVersion < CLIENT_PAYLOAD_ENCRYPTION_VERSION) {
    throw new Error("Unsupported encryptionVersion")
  }
  const txnId = body.transactionId
  if (txnId && !isRandomTransactionId(txnId)) {
    throw new Error("Encrypted transaction id must be a random UUID")
  }

  return prisma.$transaction(async (tx) => {
    const removed = await tx.encryptedPendingTransaction.deleteMany({
      where: { id: pendingId, userId },
    })
    if (removed.count !== 1) return null

    const createdAt = resolveSyntheticCreatedAt({ coarsenToUtcDay: true })
    const updatedAt = resolveSyntheticCreatedAt({ explicit: createdAt })
    const row = await tx.encryptedTransaction.create({
      data: {
        id: txnId ?? generateRandomTransactionId(),
        userId,
        encryptedPayload: body.encryptedPayload,
        encryptionVersion: body.encryptionVersion,
        createdAt,
        updatedAt,
      },
    })
    return {
      id: row.id,
      encryptedPayload: row.encryptedPayload,
      encryptionVersion: row.encryptionVersion,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }
  })
}

/**
 * Atomically removes a pending row and creates the expense transaction.
 * Concurrent confirms for the same pending id create at most one transaction.
 */
export async function confirmPendingTransactionAtomic(
  userId: string,
  pendingId: string,
  envelopeId: string,
  overrides: ConfirmPendingOverrides = {},
): Promise<ConfirmedPendingTransaction | null> {
  await guardUserPlaintextTransactionWrite(userId)

  return prisma.$transaction(async (tx) => {
    const pending = await tx.pendingTransaction.findFirst({
      where: { id: pendingId, userId },
    })
    if (!pending) return null

    const removed = await tx.pendingTransaction.deleteMany({
      where: { id: pendingId, userId },
    })
    if (removed.count !== 1) {
      return null
    }

    const {
      finalPayee,
      finalDate,
      finalAmount,
      finalNotes,
      finalTags,
    } = resolveConfirmFields(pending, overrides)

    const btcPrice =
      overrides.btcPrice !== undefined
        ? overrides.btcPrice
        : await getBtcPriceForDate(finalDate.toISOString().split("T")[0]!)
    const absAmount = Math.abs(finalAmount)

    const transaction = await tx.transaction.create({
      data: {
        userId,
        envelopeId,
        date: finalDate,
        payee: finalPayee,
        amount: absAmount,
        type: "expense",
        source: pending.source,
        tags: finalTags,
        notes: finalNotes ?? null,
        satsAmount: btcPrice ? usdToSats(absAmount, btcPrice) : null,
      },
    })

    return {
      id: transaction.id,
      date: transaction.date.toISOString().split("T")[0]!,
      payee: transaction.payee,
      amount: transaction.amount,
      type: transaction.type,
      envelopeId: transaction.envelopeId,
      tags: parseTagsJson(transaction.tags),
      notes: transaction.notes ?? null,
      satsAmount: transaction.satsAmount ?? null,
      recurringId: transaction.recurringId ?? null,
    }
  })
}