/**
 * Client-side recovery bundle validation, checksum, optional passphrase wrap, and portable decrypt.
 */

import { hexToUint8, uint8ToHex } from "@/lib/crypto"
import { decryptClientPayload } from "@/lib/client-encrypted-payload"
import { decryptFieldAsymmetric } from "@/lib/crypto"
import {
  RECOVERY_EXPORT_FORMAT_VERSION,
  type RecoveryExportCategory,
} from "@/lib/recovery-export-categories"
import type { TransactionSecretPayload } from "@/lib/transaction-record-crypto"
import { userUsesFullE2eeTransactions } from "@/lib/privacy-tier"

export const RECOVERY_BUNDLE_PBKDF2_ITERATIONS = 600_000

export type RecoveryBundleData = {
  transactions?: unknown[]
  pending_transactions?: unknown[]
  budgeting?: {
    envelopes: unknown[]
    tags: unknown[]
    recurringTransactions: unknown[]
    savingsGoals: unknown[]
    envelopeFundingBatches: unknown[]
    recurringFundingRules: unknown[]
  }
  aliases_shortcuts?: {
    payeeDisplayAliases: unknown[]
    transactionShortcuts: unknown[]
  }
  runway?: {
    runwayPlan: unknown | null
    btcLoans: unknown[]
    pendingBtcSales: unknown[]
    runwayJournalEntries: unknown[]
  }
  connected_banks?: {
    plaidItems: unknown[]
  }
}

export interface RecoveryBundleEnvelope {
  formatVersion: typeof RECOVERY_EXPORT_FORMAT_VERSION
  privacyTier: string
  exportedAt: string
  categories: RecoveryExportCategory[]
  counts: Partial<Record<RecoveryExportCategory, number>>
  data: RecoveryBundleData
  checksum: string
}

export interface PassphraseWrappedRecoveryExport {
  formatVersion: typeof RECOVERY_EXPORT_FORMAT_VERSION
  kind: "passphrase-wrapped-recovery-bundle"
  algorithm: "AES-256-GCM"
  kdf: {
    name: "PBKDF2"
    hash: "SHA-256"
    iterations: typeof RECOVERY_BUNDLE_PBKDF2_ITERATIONS
    saltHex: string
  }
  ivHex: string
  ciphertextHex: string
}

export type RecoveryBundleChecksumInput = Omit<RecoveryBundleEnvelope, "checksum">

export function recoveryBundleChecksumPayload(
  envelope: RecoveryBundleChecksumInput,
): string {
  return JSON.stringify({
    formatVersion: envelope.formatVersion,
    privacyTier: envelope.privacyTier,
    exportedAt: envelope.exportedAt,
    categories: envelope.categories,
    counts: envelope.counts,
    data: envelope.data,
  })
}

export async function computeRecoveryBundleChecksum(
  envelope: RecoveryBundleChecksumInput,
): Promise<string> {
  const data = new TextEncoder().encode(recoveryBundleChecksumPayload(envelope))
  const hash = await crypto.subtle.digest("SHA-256", data)
  return uint8ToHex(new Uint8Array(hash))
}

export async function verifyRecoveryBundleChecksum(
  bundle: RecoveryBundleEnvelope,
): Promise<boolean> {
  const expected = await computeRecoveryBundleChecksum({
    formatVersion: bundle.formatVersion,
    privacyTier: bundle.privacyTier,
    exportedAt: bundle.exportedAt,
    categories: bundle.categories,
    counts: bundle.counts,
    data: bundle.data,
  })
  return expected === bundle.checksum
}

function parseRecoveryBundleShape(value: unknown): RecoveryBundleEnvelope {
  if (!value || typeof value !== "object") throw new Error("Invalid recovery bundle")
  const bundle = value as RecoveryBundleEnvelope
  if (bundle.formatVersion !== RECOVERY_EXPORT_FORMAT_VERSION) {
    throw new Error("Unsupported recovery bundle format version")
  }
  if (typeof bundle.privacyTier !== "string") throw new Error("Invalid privacyTier")
  if (typeof bundle.exportedAt !== "string") throw new Error("Invalid exportedAt")
  if (!Array.isArray(bundle.categories)) throw new Error("Invalid categories")
  if (!bundle.counts || typeof bundle.counts !== "object") throw new Error("Invalid counts")
  if (!bundle.data || typeof bundle.data !== "object") throw new Error("Invalid data")
  if (typeof bundle.checksum !== "string" || bundle.checksum.length !== 64) {
    throw new Error("Invalid checksum")
  }
  return bundle
}

export async function validateRecoveryBundleEnvelope(
  value: unknown,
): Promise<RecoveryBundleEnvelope> {
  const bundle = parseRecoveryBundleShape(value)
  if (!(await verifyRecoveryBundleChecksum(bundle))) {
    throw new Error("Recovery bundle checksum mismatch")
  }
  return bundle
}

function validateExportPassphrase(password: string): void {
  if (typeof password !== "string" || password.length < 12 || password.length > 1024) {
    throw new Error("Export passphrase must be 12 to 1024 characters")
  }
}

function wrapAad(envelope: Omit<PassphraseWrappedRecoveryExport, "ciphertextHex">): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify([
      "bitbudget-recovery-bundle",
      envelope.formatVersion,
      envelope.kind,
      envelope.algorithm,
      envelope.kdf,
      envelope.ivHex,
    ]),
  )
}

async function deriveWrapKey(password: string, saltHex: string): Promise<CryptoKey> {
  const passwordBytes = new TextEncoder().encode(password)
  try {
    const material = await crypto.subtle.importKey("raw", passwordBytes, "PBKDF2", false, [
      "deriveKey",
    ])
    return await crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        iterations: RECOVERY_BUNDLE_PBKDF2_ITERATIONS,
        salt: hexToUint8(saltHex),
      },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    )
  } finally {
    passwordBytes.fill(0)
  }
}

export async function createPassphraseWrappedRecoveryExport(
  bundle: RecoveryBundleEnvelope,
  password: string,
): Promise<PassphraseWrappedRecoveryExport> {
  validateExportPassphrase(password)
  await validateRecoveryBundleEnvelope(bundle)
  const salt = crypto.getRandomValues(new Uint8Array(32))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const saltHex = uint8ToHex(salt)
  const ivHex = uint8ToHex(iv)
  const envelope: Omit<PassphraseWrappedRecoveryExport, "ciphertextHex"> = {
    formatVersion: RECOVERY_EXPORT_FORMAT_VERSION,
    kind: "passphrase-wrapped-recovery-bundle",
    algorithm: "AES-256-GCM",
    kdf: {
      name: "PBKDF2",
      hash: "SHA-256",
      iterations: RECOVERY_BUNDLE_PBKDF2_ITERATIONS,
      saltHex,
    },
    ivHex,
  }
  const plaintext = new TextEncoder().encode(JSON.stringify(bundle))
  const key = await deriveWrapKey(password, saltHex)
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: wrapAad(envelope) },
    key,
    plaintext,
  )
  return { ...envelope, ciphertextHex: uint8ToHex(new Uint8Array(ciphertext)) }
}

export async function unwrapPassphraseWrappedRecoveryExport(
  wrapped: PassphraseWrappedRecoveryExport,
  password: string,
): Promise<RecoveryBundleEnvelope> {
  validateExportPassphrase(password)
  if (wrapped.kind !== "passphrase-wrapped-recovery-bundle") {
    throw new Error("Not a passphrase-wrapped recovery bundle")
  }
  const key = await deriveWrapKey(password, wrapped.kdf.saltHex)
  const plain = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: hexToUint8(wrapped.ivHex),
      additionalData: wrapAad(wrapped),
    },
    key,
    hexToUint8(wrapped.ciphertextHex),
  )
  const parsed = JSON.parse(new TextDecoder().decode(plain)) as unknown
  return validateRecoveryBundleEnvelope(parsed)
}

type PortableDecryptOutput = {
  transactions?: Array<Record<string, unknown>>
  pending_transactions?: Array<Record<string, unknown>>
}

export async function decryptPortableRecoveryData(
  bundle: RecoveryBundleEnvelope,
  secretKey: Uint8Array,
): Promise<PortableDecryptOutput> {
  await validateRecoveryBundleEnvelope(bundle)
  const fullE2ee = userUsesFullE2eeTransactions(bundle.privacyTier)
  const out: PortableDecryptOutput = {}

  if (bundle.data.transactions?.length) {
    out.transactions = bundle.data.transactions.map((row) => {
      const r = row as Record<string, unknown>
      if (fullE2ee) {
        const payload = decryptClientPayload<TransactionSecretPayload>(
          String(r.encryptedPayload),
          secretKey,
        )
        return { id: r.id, encryptionVersion: r.encryptionVersion, ...payload }
      }
      return {
        ...r,
        payee:
          typeof r.payee === "string"
            ? decryptFieldAsymmetric(r.payee, secretKey)
            : r.payee,
        notes:
          typeof r.notes === "string" && r.notes
            ? decryptFieldAsymmetric(r.notes, secretKey)
            : r.notes ?? null,
      }
    })
  }

  if (bundle.data.pending_transactions?.length) {
    out.pending_transactions = bundle.data.pending_transactions.map((row) => {
      const r = row as Record<string, unknown>
      if (fullE2ee) {
        const payload = decryptClientPayload<Record<string, unknown>>(
          String(r.encryptedPayload),
          secretKey,
        )
        return { id: r.id, ...payload }
      }
      return {
        ...r,
        payee:
          typeof r.payee === "string"
            ? decryptFieldAsymmetric(r.payee, secretKey)
            : r.payee,
        notes:
          typeof r.notes === "string" && r.notes
            ? decryptFieldAsymmetric(r.notes, secretKey)
            : r.notes ?? null,
      }
    })
  }

  return out
}