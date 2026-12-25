import { hmac } from "@noble/hashes/hmac.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js"
import { looksLikeAsymmetricCiphertext, uint8ToHex } from "@/lib/crypto"
import { decryptMerchantField } from "@/lib/merchant-field-crypto"
import { normalizePayeeKey, type PayeeAliasRule } from "@/lib/payee-canonical"

export const PAYEE_ALIAS_LOOKUP_DOMAIN = "bitbudget-payee-alias-v1"
export const ALIAS_LEGACY_LOOKUP_PREFIX = "leg:"
export const ALIAS_LOOKUP_PREFIX = "bbk1:"

export interface PayeeAliasApiRow {
  id: string
  sourceLookupKey?: string
  sourceNormalized: string
  canonicalPayee: string
}

export type PayeeAliasUpsertBody =
  | { sourceLabel: string; canonicalPayee: string }
  | {
      sourceLookupKey: string
      sourceNormalized: string
      canonicalPayee: string
    }

function normalizeSeedHex(seedHex: string): string {
  const hex = seedHex.trim().toLowerCase()
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-f]+$/.test(hex)) {
    throw new Error("Invalid privacy-key seed for alias lookup derivation")
  }
  if (hex.length < 32) {
    throw new Error("Privacy-key seed too short for alias lookup derivation")
  }
  return hex
}

export function legacyPayeeAliasLookupKey(normalizedSource: string): string {
  return `${ALIAS_LEGACY_LOOKUP_PREFIX}${normalizedSource}`
}

export function payeeAliasLookupKey(normalizedSource: string, seedHex: string): string {
  const key = hexToBytes(normalizeSeedHex(seedHex))
  const message = `${PAYEE_ALIAS_LOOKUP_DOMAIN}|${normalizedSource}`
  const mac = hmac(sha256, key, utf8ToBytes(message))
  return ALIAS_LOOKUP_PREFIX + bytesToHex(mac.slice(0, 16))
}

export function isEncryptedPayeeAliasRow(row: {
  sourceLookupKey?: string
  canonicalPayee: string
}): boolean {
  return (
    typeof row.sourceLookupKey === "string" &&
    row.sourceLookupKey.startsWith(ALIAS_LOOKUP_PREFIX) &&
    looksLikeAsymmetricCiphertext(row.canonicalPayee)
  )
}

export function isLegacyPayeeAliasRow(row: {
  sourceLookupKey?: string
  canonicalPayee: string
}): boolean {
  if (row.sourceLookupKey?.startsWith(ALIAS_LEGACY_LOOKUP_PREFIX)) return true
  return !looksLikeAsymmetricCiphertext(row.canonicalPayee)
}

export function decryptPayeeAliasApiRows(
  rows: PayeeAliasApiRow[],
  secretKey: Uint8Array | null,
): PayeeAliasRule[] {
  return rows.map((row) => ({
    id: row.id,
    sourceNormalized: decryptMerchantField(row.sourceNormalized, secretKey),
    canonicalPayee: decryptMerchantField(row.canonicalPayee, secretKey),
  }))
}

/**
 * Build JSON body for POST /api/payee-aliases (encrypted when `encrypt` produces ciphertext).
 */
export async function preparePayeeAliasUpsertBody(
  sourceLabel: string,
  canonicalPayee: string,
  encrypt: (plaintext: string) => Promise<string>,
  privacyKeySeed: Uint8Array | null,
): Promise<PayeeAliasUpsertBody> {
  const src = sourceLabel.trim()
  const canon = canonicalPayee.trim()
  const norm = normalizePayeeKey(src)
  const canonEnc = await encrypt(canon)
  if (
    privacyKeySeed &&
    looksLikeAsymmetricCiphertext(canonEnc)
  ) {
    const sourceEnc = await encrypt(norm)
    if (!looksLikeAsymmetricCiphertext(sourceEnc)) {
      throw new Error("Failed to encrypt payee alias source key")
    }
    const sourceLookupKey = payeeAliasLookupKey(norm, uint8ToHex(privacyKeySeed))
    return {
      sourceLookupKey,
      sourceNormalized: sourceEnc,
      canonicalPayee: canonEnc,
    }
  }
  return { sourceLabel: src, canonicalPayee: canon }
}

export async function fetchDecryptedPayeeAliases(
  withPrivacyKey: <T>(fn: (key: Uint8Array) => T | Promise<T>) => Promise<T | null>,
): Promise<PayeeAliasRule[]> {
  const res = await fetch("/api/payee-aliases")
  if (!res.ok) return []
  const rows = (await res.json()) as PayeeAliasApiRow[]
  if (!Array.isArray(rows)) return []
  const unlocked = await withPrivacyKey((key) => decryptPayeeAliasApiRows(rows, key))
  return unlocked ?? decryptPayeeAliasApiRows(rows, null)
}

export async function postPayeeAliasUpsert(
  sourceLabel: string,
  canonicalPayee: string,
  deps: {
    encryptForStorage: (plaintext: string) => Promise<string>
    withPrivacyKey: <T>(fn: (key: Uint8Array) => T | Promise<T>) => Promise<T | null>
  },
): Promise<Response> {
  let privacyKey: Uint8Array | null = null
  await deps.withPrivacyKey((key) => {
    privacyKey = key
    return null
  })
  const body = await preparePayeeAliasUpsertBody(
    sourceLabel,
    canonicalPayee,
    deps.encryptForStorage,
    privacyKey,
  )
  return fetch("/api/payee-aliases", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}