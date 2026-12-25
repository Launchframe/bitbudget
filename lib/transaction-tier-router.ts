import { prisma } from "@/lib/db"
import { CLIENT_PAYLOAD_ENCRYPTION_VERSION } from "@/lib/client-encrypted-payload"
import { encryptFieldForUser } from "@/lib/server-encrypt"
import { userUsesFullE2eeTransactions } from "@/lib/privacy-tier"
import { resolveSyntheticCreatedAt, type SyntheticCreatedAtInput } from "@/lib/synthetic-created-at"
import {
  generateRandomTransactionId,
  isRandomTransactionId,
  validateTransactionEncryptedPayload,
} from "@/lib/transaction-record-crypto"

export class PlaintextTransactionWriteForbiddenError extends Error {
  readonly code = "PLAINTEXT_TRANSACTION_WRITE_FORBIDDEN" as const
  constructor() {
    super("full_e2ee accounts must use EncryptedTransaction / EncryptedPendingTransaction tables")
    this.name = "PlaintextTransactionWriteForbiddenError"
  }
}

export class EncryptionPublicKeyRequiredError extends Error {
  readonly code = "ENCRYPTION_PUBLIC_KEY_REQUIRED" as const
  constructor() {
    super("Public encryption key required for full_e2ee transaction storage")
    this.name = "EncryptionPublicKeyRequiredError"
  }
}

export function assertPlaintextTransactionWriteAllowed(
  privacyTier: string | null | undefined,
): void {
  if (userUsesFullE2eeTransactions(privacyTier)) {
    throw new PlaintextTransactionWriteForbiddenError()
  }
}

export function assertEncryptionPublicKeyPresent(
  publicKeyHex: string | null | undefined,
): void {
  if (!publicKeyHex?.trim()) throw new EncryptionPublicKeyRequiredError()
}

export function sealJsonForUser(publicKeyHex: string, payload: unknown): string {
  assertEncryptionPublicKeyPresent(publicKeyHex)
  const enc = encryptFieldForUser(JSON.stringify(payload), publicKeyHex)
  if (!enc || !validateTransactionEncryptedPayload(enc)) {
    throw new EncryptionPublicKeyRequiredError()
  }
  return enc
}

export async function createEncryptedTransactionForUser(args: {
  userId: string
  privacyTier: string
  publicKeyHex: string
  encryptedPayload: string
  encryptionVersion: number
  id?: string
  syntheticCreatedAt?: SyntheticCreatedAtInput
}) {
  if (!userUsesFullE2eeTransactions(args.privacyTier)) {
    throw new Error("createEncryptedTransactionForUser requires full_e2ee tier")
  }
  assertEncryptionPublicKeyPresent(args.publicKeyHex)
  if (!validateTransactionEncryptedPayload(args.encryptedPayload)) {
    throw new Error("Invalid encryptedPayload")
  }
  if (args.id && !isRandomTransactionId(args.id)) {
    throw new Error("Encrypted transaction id must be a random UUID")
  }

  const createdAt = resolveSyntheticCreatedAt({
    coarsenToUtcDay: true,
    ...args.syntheticCreatedAt,
  })
  const updatedAt = resolveSyntheticCreatedAt({
    ...args.syntheticCreatedAt,
    explicit: args.syntheticCreatedAt?.explicit ?? createdAt,
  })

  return prisma.encryptedTransaction.create({
    data: {
      id: args.id ?? generateRandomTransactionId(),
      userId: args.userId,
      encryptedPayload: args.encryptedPayload,
      encryptionVersion: args.encryptionVersion,
      createdAt,
      updatedAt,
    },
  })
}

export async function createEncryptedPendingForUser(args: {
  userId: string
  privacyTier: string
  publicKeyHex: string
  encryptedPayload: string
  encryptionVersion?: number
  id?: string
  syntheticCreatedAt?: SyntheticCreatedAtInput
}) {
  if (!userUsesFullE2eeTransactions(args.privacyTier)) {
    throw new Error("createEncryptedPendingForUser requires full_e2ee tier")
  }
  const createdAt = resolveSyntheticCreatedAt({
    coarsenToUtcDay: true,
    ...args.syntheticCreatedAt,
  })

  return prisma.encryptedPendingTransaction.create({
    data: {
      id: args.id ?? generateRandomTransactionId(),
      userId: args.userId,
      encryptedPayload: args.encryptedPayload,
      encryptionVersion: args.encryptionVersion ?? CLIENT_PAYLOAD_ENCRYPTION_VERSION,
      createdAt,
    },
  })
}

export type PlaidCleartextIngest = {
  payee: string
  amount: number
  date: Date
  source: string
  category?: string | null
  plaidTransactionId: string
  notes?: string | null
}

export async function routePlaidIngestForUser(args: {
  userId: string
  privacyTier: string
  publicKeyHex: string | null
  confidence: number
  suggestedEnvelopeId: string | null
  cleartext: PlaidCleartextIngest
}) {
  const fullE2ee = userUsesFullE2eeTransactions(args.privacyTier)

  if (fullE2ee) {
    assertEncryptionPublicKeyPresent(args.publicKeyHex)
    const encryptedPayload = sealJsonForUser(args.publicKeyHex!, {
      source: args.cleartext.source,
      payee: args.cleartext.payee,
      amount: args.cleartext.amount,
      date: args.cleartext.date.toISOString().slice(0, 10),
      notes: args.cleartext.notes ?? null,
      suggestedEnvelopeId: args.suggestedEnvelopeId,
      confidence: args.confidence,
      category: args.cleartext.category ?? null,
      plaidTransactionId: args.cleartext.plaidTransactionId,
    })
  return createEncryptedPendingForUser({
      userId: args.userId,
      privacyTier: args.privacyTier,
      publicKeyHex: args.publicKeyHex!,
      encryptedPayload,
    })
  }

  return prisma.pendingTransaction.create({
    data: {
      userId: args.userId,
      source: args.cleartext.source,
      payee: args.cleartext.payee,
      amount: args.cleartext.amount,
      date: args.cleartext.date,
      notes: args.cleartext.notes ?? null,
      suggestedEnvelopeId: args.suggestedEnvelopeId,
      confidence: args.confidence,
      rawInput: JSON.stringify({
        plaid_transaction_id: args.cleartext.plaidTransactionId,
        category: args.cleartext.category,
      }),
      tags: "[]",
    },
  })
}

export async function listEncryptedTransactionsForUser(
  userId: string,
  options?: { updatedSince?: Date },
) {
  return prisma.encryptedTransaction.findMany({
    where: {
      userId,
      ...(options?.updatedSince ? { updatedAt: { gte: options.updatedSince } } : {}),
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
  })
}

export async function listEncryptedPendingForUser(userId: string) {
  return prisma.encryptedPendingTransaction.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  })
}

/** Fail-closed before any plaintext `Transaction` / `PendingTransaction` write. */
export async function guardUserPlaintextTransactionWrite(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { privacyTier: true },
  })
  assertPlaintextTransactionWriteAllowed(user?.privacyTier)
}