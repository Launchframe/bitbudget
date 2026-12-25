"use client"

import {
  CLIENT_PAYLOAD_ENCRYPTION_VERSION,
  decryptClientPayload,
  encryptClientPayload,
} from "@/lib/client-encrypted-payload"
import type { Transaction } from "@/lib/data"
import {
  isEncryptedSplitRow,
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