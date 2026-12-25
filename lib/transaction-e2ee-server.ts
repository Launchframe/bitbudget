import { CLIENT_PAYLOAD_ENCRYPTION_VERSION } from "@/lib/client-encrypted-payload"
import { resolveSyntheticCreatedAt, type SyntheticCreatedAtInput } from "@/lib/synthetic-created-at"
import {
  TRANSACTION_E2EE_PLACEHOLDER_PAYEE,
  TRANSACTION_E2EE_SERVER_DATE_SENTINEL,
  validateTransactionEncryptedPayload,
  type TransactionSecretPayload,
} from "@/lib/transaction-record-crypto"
import { userUsesFullE2eeTransactions } from "@/lib/privacy-tier"

export type TransactionWriteContext = {
  privacyTier: string | null | undefined
  syntheticCreatedAt?: SyntheticCreatedAtInput
}

export function shouldUseFullE2eeTransactionWrite(ctx: TransactionWriteContext): boolean {
  return userUsesFullE2eeTransactions(ctx.privacyTier)
}

export function buildFullE2eeTransactionCreateData(args: {
  userId: string
  envelopeId: string
  type: string
  tags: string
  source: string
  encryptedPayload: string
  encryptionVersion: number
  id?: string
  recurringId?: string | null
  excludeFromMainHistory?: boolean
  fundingBatchId?: string | null
  syntheticCreatedAt?: SyntheticCreatedAtInput
}) {
  if (args.encryptionVersion < CLIENT_PAYLOAD_ENCRYPTION_VERSION) {
    throw new Error("encryptionVersion must be >= CLIENT_PAYLOAD_ENCRYPTION_VERSION for full E2EE")
  }
  if (!validateTransactionEncryptedPayload(args.encryptedPayload)) {
    throw new Error("Invalid encryptedPayload")
  }

  const createdAt = resolveSyntheticCreatedAt({
    coarsenToUtcDay: true,
    ...args.syntheticCreatedAt,
  })

  return {
    ...(args.id ? { id: args.id } : {}),
    userId: args.userId,
    envelopeId: args.envelopeId,
    date: TRANSACTION_E2EE_SERVER_DATE_SENTINEL,
    payee: TRANSACTION_E2EE_PLACEHOLDER_PAYEE,
    amount: 0,
    type: args.type,
    tags: args.tags,
    notes: null,
    satsAmount: null,
    source: args.source,
    recurringId: args.recurringId ?? null,
    excludeFromMainHistory: args.excludeFromMainHistory ?? false,
    fundingBatchId: args.fundingBatchId ?? null,
    encryptedPayload: args.encryptedPayload,
    encryptionVersion: args.encryptionVersion,
    createdAt,
  }
}

/** Server-side Plaid ingest: seal entire parsed row into client payload (in memory). */
export function buildPlaidFullE2eeEncryptedPayloadFromCleartext(
  parsed: {
    payee: string
    amount: number
    date: Date
    notes?: string | null
    rawInput?: string | null
  },
  encrypt: (secrets: TransactionSecretPayload) => string,
): string {
  const secrets: TransactionSecretPayload = {
    payee: parsed.payee,
    notes: parsed.notes ?? null,
    amount: parsed.amount,
    date: parsed.date.toISOString().slice(0, 10),
    rawInput: parsed.rawInput ?? null,
  }
  return encrypt(secrets)
}