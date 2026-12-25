import { prisma } from "./db"
import { CLIENT_PAYLOAD_ENCRYPTION_VERSION } from "./client-encrypted-payload"
import { encryptFieldForUser } from "./server-encrypt"
import { userUsesFullE2eeTransactions } from "./privacy-tier"
import {
  assertEncryptionPublicKeyPresent,
  createEncryptedPendingForUser,
  createEncryptedTransactionForUser,
  sealJsonForUser,
} from "./transaction-tier-router"
import { looksLikeAsymmetricCiphertext } from "./crypto"

export const HIGH_CONFIDENCE_THRESHOLD = 0.75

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
  category?: string | null
  plaidTransactionId?: string | null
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

export async function routeTransaction(
  userId: string,
  parsed: ParsedTransactionForRoute,
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { publicKey: true, privacyTier: true },
  })

  const privacyTier = user?.privacyTier ?? "standard"
  const publicKey = user?.publicKey?.trim() ?? null
  const fullE2ee = userUsesFullE2eeTransactions(privacyTier)

  if (fullE2ee) {
    assertEncryptionPublicKeyPresent(publicKey)
    const route = routeByConfidence(parsed.confidence)
    let effectiveSuggestedEnvelopeId = parsed.suggestedEnvelopeId ?? null

    const pendingPayload = {
      source: parsed.source,
      payee: parsed.payee,
      amount: parsed.amount,
      date: parsed.date.toISOString().slice(0, 10),
      notes: parsed.notes ?? null,
      suggestedEnvelopeId: effectiveSuggestedEnvelopeId,
      confidence: parsed.confidence,
      category: parsed.category ?? null,
      plaidTransactionId: parsed.plaidTransactionId ?? null,
      tags: parsed.tags ?? "[]",
    }

    if (route === "live" && parsed.suggestedEnvelopeId) {
      const envelope = await prisma.envelope.findFirst({
        where: { id: parsed.suggestedEnvelopeId, userId, archived: false },
      })
      if (envelope) {
        const encryptedPayload = sealJsonForUser(publicKey!, {
          envelopeId: parsed.suggestedEnvelopeId,
          type: "expense",
          tags: JSON.parse(parsed.tags ?? "[]"),
          source: parsed.source,
          payee: parsed.payee,
          notes: parsed.notes ?? null,
          amount: parsed.amount,
          date: parsed.date.toISOString().slice(0, 10),
          satsAmount: null,
        })
        const transaction = await createEncryptedTransactionForUser({
          userId,
          privacyTier,
          publicKeyHex: publicKey!,
          encryptedPayload,
          encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION,
        })
        return { route: "live" as const, id: transaction.id }
      }
      effectiveSuggestedEnvelopeId = null
      console.warn(
        `[confidence-router] envelope ${parsed.suggestedEnvelopeId} not found for user ${userId}; routing to pending`,
      )
    }

    const encryptedPayload = sealJsonForUser(publicKey!, {
      ...pendingPayload,
      suggestedEnvelopeId: effectiveSuggestedEnvelopeId,
    })
    const pending = await createEncryptedPendingForUser({
      userId,
      privacyTier,
      publicKeyHex: publicKey!,
      encryptedPayload,
    })
    return { route: "pending" as const, id: pending.id }
  }

  if (!publicKey) {
    const hasSensitiveText =
      String(parsed.payee ?? "").trim() !== "" ||
      (parsed.notes != null && String(parsed.notes).trim() !== "")
    if (hasSensitiveText) {
      throw new EncryptionSetupRequiredError()
    }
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