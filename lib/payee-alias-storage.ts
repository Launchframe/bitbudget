import { hmac } from "@noble/hashes/hmac.js"
import { sha256 } from "@noble/hashes/sha2.js"
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js"
import { looksLikeAsymmetricCiphertext, uint8ToHex } from "@/lib/crypto"
import { PayeeAliasSaveError } from "@/lib/payee-alias-errors"
import { decryptMerchantField } from "@/lib/merchant-field-crypto"
import { normalizePayeeKey, type PayeeAliasRule } from "@/lib/payee-canonical"

export const PAYEE_ALIAS_LOOKUP_DOMAIN = "bitbudget-payee-alias-v1"
export const ALIAS_LEGACY_LOOKUP_PREFIX = "leg:"
export const ALIAS_LOOKUP_PREFIX = "bbk1:"

/** 128-bit HMAC hex (16 bytes) after `bbk1:` prefix. */
export const ENCRYPTED_ALIAS_LOOKUP_KEY_RE = /^bbk1:[0-9a-f]{32}$/

export interface PayeeAliasApiRow {
  id: string
  sourceLookupKey?: string
  sourceNormalized: string
  canonicalPayee: string
}

export interface PayeeAliasUpsertBody {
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

export function isValidEncryptedAliasLookupKey(sourceLookupKey: string): boolean {
  return ENCRYPTED_ALIAS_LOOKUP_KEY_RE.test(sourceLookupKey.trim().toLowerCase())
}

export function isEncryptedPayeeAliasRow(row: {
  sourceLookupKey?: string
  canonicalPayee: string
}): boolean {
  return (
    typeof row.sourceLookupKey === "string" &&
    isValidEncryptedAliasLookupKey(row.sourceLookupKey) &&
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
 * Build encrypted JSON body for POST /api/payee-aliases. Fails closed when the privacy key is missing.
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
  if (norm.length < 2) {
    throw new PayeeAliasSaveError("encryption_failed")
  }
  if (!privacyKeySeed) {
    throw new PayeeAliasSaveError("privacy_key_required")
  }

  const canonEnc = await encrypt(canon)
  if (!looksLikeAsymmetricCiphertext(canonEnc)) {
    throw new PayeeAliasSaveError("encryption_failed")
  }
  const sourceEnc = await encrypt(norm)
  if (!looksLikeAsymmetricCiphertext(sourceEnc)) {
    throw new PayeeAliasSaveError("encryption_failed")
  }
  const sourceLookupKey = payeeAliasLookupKey(norm, uint8ToHex(privacyKeySeed))
  return {
    sourceLookupKey,
    sourceNormalized: sourceEnc,
    canonicalPayee: canonEnc,
  }
}

export async function fetchPayeeAliasApiRows(): Promise<PayeeAliasApiRow[]> {
  const res = await fetch("/api/payee-aliases")
  if (!res.ok) return []
  const rows = (await res.json()) as PayeeAliasApiRow[]
  return Array.isArray(rows) ? rows : []
}

export async function deletePayeeAliasById(id: string): Promise<boolean> {
  const res = await fetch(`/api/payee-aliases?id=${encodeURIComponent(id)}`, {
    method: "DELETE",
  })
  return res.ok
}

/** Legacy rows keyed by `leg:` + normalized source for the same import descriptor. */
export function legacyPayeeAliasRowIdsForSource(
  rows: PayeeAliasApiRow[],
  sourceLabel: string,
): string[] {
  const norm = normalizePayeeKey(sourceLabel.trim())
  if (norm.length < 2) return []
  const legacyKey = legacyPayeeAliasLookupKey(norm)
  return rows
    .filter((row) => isLegacyPayeeAliasRow(row) && row.sourceLookupKey === legacyKey)
    .map((row) => row.id)
}

async function deleteLegacyPayeeAliasRowsForSource(
  sourceLabel: string,
  rowsBeforeUpsert?: PayeeAliasApiRow[],
): Promise<void> {
  const rows = rowsBeforeUpsert ?? (await fetchPayeeAliasApiRows())
  const ids = legacyPayeeAliasRowIdsForSource(rows, sourceLabel)
  await Promise.all(ids.map((id) => deletePayeeAliasById(id)))
}

/**
 * Re-encrypt legacy plaintext alias rows after the user unlocks. Skips rows that fail encryption.
 */
export async function migrateLegacyPayeeAliasesOnUnlock(deps: {
  encryptForStorage: (plaintext: string) => Promise<string>
  withPrivacyKey: <T>(fn: (key: Uint8Array) => T | Promise<T>) => Promise<T | null>
}): Promise<void> {
  const rows = await fetchPayeeAliasApiRows()
  const legacyRows = rows.filter(isLegacyPayeeAliasRow)
  if (legacyRows.length === 0) return

  const decrypted = await deps.withPrivacyKey((key) => decryptPayeeAliasApiRows(legacyRows, key))
  if (!decrypted) return

  for (let i = 0; i < legacyRows.length; i += 1) {
    const row = legacyRows[i]
    const rule = decrypted[i]
    if (!row || !rule) continue
    const sourceLabel = rule.sourceNormalized.trim()
    const canonical = rule.canonicalPayee.trim()
    if (sourceLabel.length < 2 || canonical.length < 2) continue
    try {
      const res = await postPayeeAliasUpsert(sourceLabel, canonical, deps, rows)
      if (res.ok) {
        await deletePayeeAliasById(row.id)
      }
    } catch {
      /* keep legacy row until user re-saves */
    }
  }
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
  cachedRows?: PayeeAliasApiRow[],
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
  const rowsSnapshot = cachedRows ?? (await fetchPayeeAliasApiRows())
  const res = await fetch("/api/payee-aliases", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  if (res.ok) {
    await deleteLegacyPayeeAliasRowsForSource(sourceLabel, rowsSnapshot)
  }
  return res
}