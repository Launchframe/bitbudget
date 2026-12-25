import {
  bodyUsesClientEncryption,
  CLIENT_PAYLOAD_ENCRYPTION_VERSION,
} from "@/lib/client-encrypted-payload"
import { prisma } from "@/lib/db"
import { userUsesFullE2eeTransactions } from "@/lib/privacy-tier"

export type RunwayEncryptionUser = {
  publicKey: string | null
  privacyTier: string
}

export function userRequiresRunwayClientEncryption(user: RunwayEncryptionUser): boolean {
  if (userUsesFullE2eeTransactions(user.privacyTier)) return true
  return Boolean(user.publicKey?.trim())
}

export function runwayClientEncryptionRequiredMessage(): string {
  return "Client encryption required. Unlock the app and try again."
}

export function pendingSaleSensitiveKeysInBody(body: Record<string, unknown>): boolean {
  return (
    "sats" in body ||
    "markPriceUsd" in body ||
    "proceedsUsd" in body ||
    "linkedTransactionId" in body
  )
}

export function loanSensitiveKeysInBody(body: Record<string, unknown>): boolean {
  return (
    "label" in body ||
    "principalUsd" in body ||
    "apr" in body ||
    "aprFraction" in body ||
    "openedOn" in body ||
    "maturityOn" in body ||
    "collateralSats" in body ||
    "lenderSellPriceUsd" in body ||
    "payoffStyle" in body ||
    "maturityBillOverrideUsd" in body
  )
}

export function planSensitiveKeysInBody(body: Record<string, unknown>): boolean {
  return (
    "quitDate" in body ||
    "runwayIncomeUsd" in body ||
    "livingBaselineOverrideUsd" in body ||
    "inflationRateYear" in body ||
    "stressPercent" in body ||
    "growthRateYear" in body ||
    "editedCashFloorUsd" in body ||
    "editedBorrowCapFraction" in body ||
    "cashOverrideUsd" in body ||
    "bitcoinOverrideSats" in body ||
    "plannedLines" in body ||
    "scenarios" in body ||
    "envelopePriorities" in body
  )
}

export function bodyHasRunwaySensitivePlaintext(body: Record<string, unknown>): boolean {
  return (
    pendingSaleSensitiveKeysInBody(body) ||
    loanSensitiveKeysInBody(body) ||
    planSensitiveKeysInBody(body)
  )
}

export function assertRunwayWriteAllowed(
  user: RunwayEncryptionUser,
  body: Record<string, unknown> | null,
  opts?: { allowPublicFieldsOnly?: boolean },
): { ok: true } | { ok: false; status: 400; error: string } {
  if (!userRequiresRunwayClientEncryption(user)) return { ok: true }
  if (body && bodyUsesClientEncryption(body)) return { ok: true }
  if (opts?.allowPublicFieldsOnly && body && !bodyHasRunwaySensitivePlaintext(body)) {
    return { ok: true }
  }
  return { ok: false, status: 400, error: runwayClientEncryptionRequiredMessage() }
}

export function assertNoPlaintextOnEncryptedLoanRow(
  existingEncryptionVersion: number,
  body: Record<string, unknown> | null,
): { ok: true } | { ok: false; status: 400; error: string } {
  if (existingEncryptionVersion < CLIENT_PAYLOAD_ENCRYPTION_VERSION) return { ok: true }
  if (!body) return { ok: true }
  if (bodyUsesClientEncryption(body)) return { ok: true }
  if (loanSensitiveKeysInBody(body)) {
    return {
      ok: false,
      status: 400,
      error: "Encrypted loan rows must be updated with an encrypted payload, not plaintext fields.",
    }
  }
  return { ok: true }
}

export function assertNoPlaintextOnEncryptedSaleRow(
  existingEncryptionVersion: number,
  body: Record<string, unknown> | null,
): { ok: true } | { ok: false; status: 400; error: string } {
  if (existingEncryptionVersion < CLIENT_PAYLOAD_ENCRYPTION_VERSION) return { ok: true }
  if (!body) return { ok: true }
  if (bodyUsesClientEncryption(body)) return { ok: true }
  if (pendingSaleSensitiveKeysInBody(body)) {
    return {
      ok: false,
      status: 400,
      error: "Encrypted sale rows must be updated with an encrypted payload, not plaintext amounts.",
    }
  }
  return { ok: true }
}

export function rowStoresClientEncryption(encryptionVersion: number): boolean {
  return encryptionVersion >= CLIENT_PAYLOAD_ENCRYPTION_VERSION
}

export async function loadRunwayEncryptionUser(
  userId: string,
): Promise<RunwayEncryptionUser> {
  const row = await prisma.user.findUnique({
    where: { id: userId },
    select: { publicKey: true, privacyTier: true },
  })
  return {
    publicKey: row?.publicKey ?? null,
    privacyTier: row?.privacyTier ?? "standard",
  }
}