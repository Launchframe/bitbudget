"use client"

import {
  CLIENT_PAYLOAD_ENCRYPTION_VERSION,
  decryptClientPayload,
  encryptClientPayload,
} from "@/lib/client-encrypted-payload"
import type { Transaction } from "@/lib/data"
import {
  isFullE2eeTransactionRow,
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
  if (
    isFullE2eeTransactionRow(row) &&
    secretKey
  ) {
    const secrets = decryptClientPayload<TransactionSecretPayload>(
      row.encryptedPayload!,
      secretKey,
    )
    return {
      id: row.id,
      date: secrets.date.length > 10 ? secrets.date.slice(0, 10) : secrets.date,
      payee: secrets.payee,
      amount: secrets.amount,
      type: row.type,
      envelopeId: row.envelopeId,
      tags: row.tags,
      notes: secrets.notes,
      satsAmount: secrets.satsAmount ?? row.satsAmount ?? null,
      recurringId: row.recurringId ?? null,
      source: row.source,
      excludeFromMainHistory: row.excludeFromMainHistory,
      fundingBatchId: row.fundingBatchId,
      fundingBatchPeriodKey: row.fundingBatchPeriodKey,
      fundingBatchKind: row.fundingBatchKind,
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
    payee: txn.payee,
    notes: txn.notes ?? null,
    amount: txn.amount,
    date: txn.date,
    satsAmount: txn.satsAmount ?? null,
  }
  return {
    ...(txn.id ? { id: txn.id } : {}),
    envelopeId: txn.envelopeId,
    type: txn.type,
    tags: txn.tags,
    source: txn.source,
    encryptedPayload: encryptClientPayload(secrets, publicKey),
    encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION,
  }
}