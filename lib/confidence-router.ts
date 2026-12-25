import { prisma } from "./db"
import { CLIENT_PAYLOAD_ENCRYPTION_VERSION } from "./client-encrypted-payload"
import { encryptFieldForUser } from "./server-encrypt"
import { userUsesFullE2eeTransactions } from "./privacy-tier"
import {
  buildFullE2eeTransactionCreateData,
  buildPlaidFullE2eeEncryptedPayloadFromCleartext,
} from "./transaction-e2ee-server"
import {
  generateRandomTransactionId,
  TRANSACTION_E2EE_PLACEHOLDER_PAYEE,
  TRANSACTION_E2EE_SERVER_DATE_SENTINEL,
  type TransactionSecretPayload,
} from "./transaction-record-crypto"
import { looksLikeAsymmetricCiphertext } from "./crypto"

export const HIGH_CONFIDENCE_THRESHOLD = 0.75

/** The highest confidence value that still routes to pending (for untrusted paths). */
export const MAX_CONFIDENCE_WITHOUT_TOKEN = HIGH_CONFIDENCE_THRESHOLD - 0.01

export function routeByConfidence(confidence: number): "live" | "pending" {
  return confidence >= HIGH_CONFIDENCE_THRESHOLD ? "live" : "pending"
}

export class EncryptionSetupRequiredError extends Error {
  readonly code = "ENCRYPTION_SETUP_REQUIRED" as const

  constructor() {
    super(
      "Complete security setup before ingesting transactions with encrypted payee or note fields.",
    )
    this.name = "EncryptionSetupRequiredError"
  }
}

export interface ParsedTransactionForRoute {
  payee: string
  amount: number
  date: Date
  notes?: string | null
  suggestedEnvelopeId?: string | null
  confidence: number
  source: string
  rawInput?: string | null
  tags?: string | null
}

function requireEncryptedField(
  text: string | null | undefined,
  publicKey: string | null | undefined,
): string | null {
  const encrypted = encryptFieldForUser(text, publicKey)
  if (encrypted == null && text != null && String(text).trim() !== "") {
    throw new EncryptionSetupRequiredError()
  }
  if (encrypted == null) return null
  return encrypted
}

function encryptTransactionSecretsForUser(
  secrets: TransactionSecretPayload,
  publicKeyHex: string,
): string {
  const enc = encryptFieldForUser(JSON.stringify(secrets), publicKeyHex)
  if (!enc) throw new EncryptionSetupRequiredError()
  return enc
}

export async function routeTransaction(
  userId: string,
  parsed: ParsedTransactionForRoute,
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { publicKey: true, privacyTier: true },
  })

  const fullE2ee = userUsesFullE2eeTransactions(user?.privacyTier)
  const publicKey = user?.publicKey?.trim() ?? null

  if (!publicKey) {
    const hasSensitiveText =
      String(parsed.payee ?? "").trim() !== "" ||
      (parsed.notes != null && String(parsed.notes).trim() !== "") ||
      (parsed.rawInput != null && String(parsed.rawInput).trim() !== "")
    if (hasSensitiveText) {
      throw new EncryptionSetupRequiredError()
    }
  }

  if (fullE2ee) {
    if (!publicKey) throw new EncryptionSetupRequiredError()

    const encryptedPayload = buildPlaidFullE2eeEncryptedPayloadFromCleartext(
      parsed,
      (secrets) => encryptTransactionSecretsForUser(secrets, publicKey),
    )

    const route = routeByConfidence(parsed.confidence)
    let effectiveSuggestedEnvelopeId = parsed.suggestedEnvelopeId ?? null

    if (route === "live" && parsed.suggestedEnvelopeId) {
      const envelope = await prisma.envelope.findFirst({
        where: { id: parsed.suggestedEnvelopeId, userId, archived: false },
      })
      if (envelope) {
        const transaction = await prisma.transaction.create({
          data: buildFullE2eeTransactionCreateData({
            id: generateRandomTransactionId(),
            userId,
            envelopeId: parsed.suggestedEnvelopeId,
            type: "expense",
            tags: parsed.tags ?? "[]",
            source: parsed.source,
            encryptedPayload,
            encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION,
          }),
        })
        return { route: "live" as const, id: transaction.id }
      }
      effectiveSuggestedEnvelopeId = null
      console.warn(
        `[confidence-router] envelope ${parsed.suggestedEnvelopeId} not found for user ${userId}; routing to pending`,
      )
    }

    const pending = await prisma.pendingTransaction.create({
      data: {
        userId,
        source: parsed.source,
        payee: TRANSACTION_E2EE_PLACEHOLDER_PAYEE,
        amount: 0,
        date: TRANSACTION_E2EE_SERVER_DATE_SENTINEL,
        notes: null,
        suggestedEnvelopeId: effectiveSuggestedEnvelopeId,
        confidence: parsed.confidence,
        rawInput: encryptedPayload,
        tags: parsed.tags ?? "[]",
      },
    })
    return { route: "pending" as const, id: pending.id }
  }

  const encryptedPayee =
    requireEncryptedField(parsed.payee, publicKey) ?? parsed.payee
  const encryptedNotes =
    requireEncryptedField(parsed.notes, publicKey) ?? parsed.notes ?? null

  const route = routeByConfidence(parsed.confidence)

  let effectiveSuggestedEnvelopeId = parsed.suggestedEnvelopeId ?? null

  if (route === "live" && parsed.suggestedEnvelopeId) {
    const envelope = await prisma.envelope.findFirst({
      where: { id: parsed.suggestedEnvelopeId, userId, archived: false },
    })
    if (envelope) {
      const transaction = await prisma.transaction.create({
        data: {
          userId,
          envelopeId: parsed.suggestedEnvelopeId,
          date: parsed.date,
          payee: encryptedPayee,
          amount: parsed.amount,
          type: "expense",
          source: parsed.source,
          notes: encryptedNotes,
          tags: parsed.tags ?? "[]",
        },
      })
      return { route: "live" as const, id: transaction.id }
    }
    effectiveSuggestedEnvelopeId = null
    console.warn(
      `[confidence-router] envelope ${parsed.suggestedEnvelopeId} not found for user ${userId}; routing to pending`,
    )
  }

  let pendingRawInput = parsed.rawInput ?? null
  if (pendingRawInput && publicKey && !looksLikeAsymmetricCiphertext(pendingRawInput)) {
    pendingRawInput =
      requireEncryptedField(pendingRawInput, publicKey) ?? pendingRawInput
  }

  const pending = await prisma.pendingTransaction.create({
    data: {
      userId,
      source: parsed.source,
      payee: encryptedPayee,
      amount: parsed.amount,
      date: parsed.date,
      notes: encryptedNotes,
      suggestedEnvelopeId: effectiveSuggestedEnvelopeId,
      confidence: parsed.confidence,
      rawInput: pendingRawInput,
      tags: parsed.tags,
    },
  })
  return { route: "pending" as const, id: pending.id }
}