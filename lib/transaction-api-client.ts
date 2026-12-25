"use client"

import {
  CLIENT_PAYLOAD_ENCRYPTION_VERSION,
  decryptClientPayload,
  encryptClientPayload,
} from "@/lib/client-encrypted-payload"
import type { PendingTransaction, Transaction } from "@/lib/data"
import {
  isEncryptedSplitRow,
  type EncryptedPendingSecretPayload,
  type TransactionSecretPayload,
} from "@/lib/transaction-record-crypto"

export type ApiTransactionRow = Transaction & {
  encryptedPayload?: string | null
  encryptionVersion?: number
}

export function hydrateTransactionFromApi(
  row: ApiTransactionRow,
  secretKey: Uint8Array | null,
): Transaction {
  if (isEncryptedSplitRow(row) && secretKey) {
    const secrets = decryptClientPayload<TransactionSecretPayload>(
      row.encryptedPayload!,
      secretKey,
    )
    return {
      id: row.id,
      date: secrets.date.length > 10 ? secrets.date.slice(0, 10) : secrets.date,
      payee: secrets.payee,
      amount: secrets.amount,
      type: secrets.type as Transaction["type"],
      envelopeId: secrets.envelopeId,
      tags: secrets.tags,
      notes: secrets.notes,
      satsAmount: secrets.satsAmount ?? null,
      recurringId: secrets.recurringId ?? null,
      source: secrets.source as Transaction["source"],
      excludeFromMainHistory: secrets.excludeFromMainHistory ?? false,
      fundingBatchId: secrets.fundingBatchId ?? null,
      fundingBatchPeriodKey: row.fundingBatchPeriodKey ?? null,
      fundingBatchKind: row.fundingBatchKind ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }
  }
  const { encryptedPayload: _e, encryptionVersion: _v, ...rest } = row
  void _e
  void _v
  return rest
}

export function buildEncryptedTransactionPostBody(
  txn: Pick<
    Transaction,
    "payee" | "notes" | "amount" | "date" | "type" | "envelopeId" | "tags" | "source"
  > & { satsAmount?: number | null; id?: string },
  publicKey: Uint8Array,
): Record<string, unknown> {
  const secrets: TransactionSecretPayload = {
    envelopeId: txn.envelopeId,
    type: txn.type,
    tags: txn.tags,
    source: txn.source ?? "manual",
    payee: txn.payee,
    notes: txn.notes ?? null,
    amount: txn.amount,
    date: txn.date,
    satsAmount: txn.satsAmount ?? null,
  }
  return {
    ...(txn.id ? { id: txn.id } : {}),
    encryptedPayload: encryptClientPayload(secrets, publicKey),
    encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION,
  }
}

export function hydratePendingFromApi(
  row: PendingTransaction & { encryptedPayload?: string | null; encryptionVersion?: number },
  secretKey: Uint8Array | null,
): PendingTransaction {
  if (isEncryptedSplitRow(row) && secretKey) {
    const secrets = decryptClientPayload<EncryptedPendingSecretPayload>(
      row.encryptedPayload!,
      secretKey,
    )
    return {
      id: row.id,
      source: secrets.source as PendingTransaction["source"],
      payee: secrets.payee,
      amount: secrets.amount,
      date: secrets.date.length > 10 ? secrets.date.slice(0, 10) : secrets.date,
      notes: secrets.notes ?? null,
      suggestedEnvelopeId: secrets.suggestedEnvelopeId ?? null,
      confidence: secrets.confidence,
      rawInput: secrets.plaidTransactionId
        ? JSON.stringify({ plaid_transaction_id: secrets.plaidTransactionId })
        : null,
      tags: secrets.tags ?? "[]",
      createdAt: row.createdAt,
    }
  }
  return row
}

export function buildEncryptedPendingConfirmBody(
  pending: Pick<
    PendingTransaction,
    "payee" | "notes" | "amount" | "date" | "source"
  > & { suggestedEnvelopeId: string | null; tags?: string | null },
  envelopeId: string,
  publicKey: Uint8Array,
  opts?: {
    payee?: string
    amount?: number
    notes?: string | null
    date?: string
    tags?: string[]
  },
): { encryptedPayload: string; encryptionVersion: number } {
  let tags: string[] = []
  if (Array.isArray(opts?.tags) && opts.tags.every((t) => typeof t === "string")) {
    tags = opts.tags.filter((t) => t.trim().length > 0)
  } else if (typeof (pending as { tags?: string | null }).tags === "string") {
    try {
      const parsed = JSON.parse((pending as { tags: string }).tags) as unknown
      if (Array.isArray(parsed) && parsed.every((x) => typeof x === "string")) {
        tags = parsed.filter((t) => t.trim().length > 0)
      }
    } catch {
      tags = []
    }
  }
  const date =
    typeof opts?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(opts.date)
      ? opts.date
      : pending.date.length > 10
        ? pending.date.slice(0, 10)
        : pending.date

  const secrets: TransactionSecretPayload = {
    envelopeId,
    type: "expense",
    tags,
    source: pending.source,
    payee: opts?.payee?.trim() || pending.payee,
    notes: opts?.notes !== undefined ? opts.notes : (pending.notes ?? null),
    amount: typeof opts?.amount === "number" ? opts.amount : pending.amount,
    date,
    satsAmount: null,
  }
  return {
    encryptedPayload: encryptClientPayload(secrets, publicKey),
    encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION,
  }
}