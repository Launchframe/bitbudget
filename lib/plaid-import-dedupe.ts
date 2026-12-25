import crypto from "node:crypto"
import { prisma } from "@/lib/db"
import { Prisma } from "@prisma/client"

export class PlaidImportHmacSecretMissingError extends Error {
  readonly code = "PLAID_IMPORT_HMAC_SECRET_MISSING" as const
  constructor() {
    super("PLAID_IMPORT_HMAC_SECRET must be configured in production")
    this.name = "PlaidImportHmacSecretMissingError"
  }
}

function resolvePlaidImportHmacSecret(): string {
  const fromEnv = process.env.PLAID_IMPORT_HMAC_SECRET?.trim()
  if (fromEnv) return fromEnv
  if (process.env.NODE_ENV === "production") {
    throw new PlaidImportHmacSecretMissingError()
  }
  return "bitbudget-plaid-import-dev-secret"
}

function plaidImportHmacKey(userId: string): string {
  const secret = resolvePlaidImportHmacSecret()
  return `${secret}:${userId}`
}

/** Per-user HMAC of Plaid transaction id — preferred stored digest. */
export function plaidTransactionIdDigest(userId: string, plaidTransactionId: string): string {
  return crypto
    .createHmac("sha256", plaidImportHmacKey(userId))
    .update(plaidTransactionId, "utf8")
    .digest("hex")
}

/** Legacy migration backfill: sha256(userId:plaidTransactionId) without HMAC key. */
export function plaidTransactionIdLegacySha256Digest(
  userId: string,
  plaidTransactionId: string,
): string {
  return crypto
    .createHash("sha256")
    .update(`${userId}:${plaidTransactionId}`, "utf8")
    .digest("hex")
}

export function plaidTransactionIdLookupHashes(
  userId: string,
  plaidTransactionId: string,
): string[] {
  const hmac = plaidTransactionIdDigest(userId, plaidTransactionId)
  const legacy = plaidTransactionIdLegacySha256Digest(userId, plaidTransactionId)
  return hmac === legacy ? [hmac] : [hmac, legacy]
}

export async function isPlaidTransactionAlreadyImported(
  userId: string,
  plaidTransactionId: string,
): Promise<boolean> {
  const hashes = plaidTransactionIdLookupHashes(userId, plaidTransactionId)
  const row = await prisma.plaidImportedTransaction.findFirst({
    where: { userId, plaidTransactionIdHash: { in: hashes } },
    select: { id: true, plaidTransactionIdHash: true },
  })
  if (!row) return false
  const preferred = plaidTransactionIdDigest(userId, plaidTransactionId)
  if (row.plaidTransactionIdHash !== preferred) {
    await prisma.plaidImportedTransaction.update({
      where: { id: row.id },
      data: { plaidTransactionIdHash: preferred },
    })
  }
  return true
}

/** Insert dedupe row; returns false when already imported (HMAC or legacy hash). */
export async function claimPlaidImportedTransaction(
  userId: string,
  plaidTransactionId: string,
): Promise<boolean> {
  if (await isPlaidTransactionAlreadyImported(userId, plaidTransactionId)) {
    return false
  }
  const hmac = plaidTransactionIdDigest(userId, plaidTransactionId)
  try {
    await prisma.plaidImportedTransaction.create({
      data: { userId, plaidTransactionIdHash: hmac },
    })
    return true
  } catch (e) {
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      e.code === "P2002"
    ) {
      return false
    }
    throw e
  }
}

export async function releasePlaidImportedTransactionClaim(
  userId: string,
  plaidTransactionId: string,
): Promise<void> {
  const hmac = plaidTransactionIdDigest(userId, plaidTransactionId)
  await prisma.plaidImportedTransaction.deleteMany({
    where: { userId, plaidTransactionIdHash: hmac },
  })
}