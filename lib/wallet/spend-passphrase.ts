import { bytesToHex, hexToBytes } from "@/lib/wallet/public-data-tools"

/**
 * Spending passphrase. It is not the login, the privacy-key passphrase, or
 * the recovery-file password. The client and the co-signer both run this KDF;
 * the server uses the result to unwrap share B at sign time and does not
 * store the passphrase. A passkey grant for arming is bound to
 * {@link spendPassphraseDigest}, which is not itself a passphrase hash a
 * database reader can grind without the salt.
 */

export const SPEND_PASSPHRASE_ITERATIONS = 600_000
export const SPEND_PASSPHRASE_MIN = 8
export const SPEND_PASSPHRASE_MAX = 128

export function normalizeSpendPassphrase(value: string): string {
  const trimmed = value.normalize("NFKC").trim()
  if (trimmed.length < SPEND_PASSPHRASE_MIN || trimmed.length > SPEND_PASSPHRASE_MAX) throw new Error("passphrase-rejected")
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) throw new Error("passphrase-rejected")
  return trimmed
}

function ownedBytes(value: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(value.byteLength)
  copy.set(value)
  return copy
}

export async function deriveSpendPassphraseKey(passphrase: string, salt: Uint8Array, iterations = SPEND_PASSPHRASE_ITERATIONS): Promise<Uint8Array<ArrayBuffer>> {
  const encoded = new TextEncoder().encode(passphrase)
  const saltBytes = ownedBytes(salt)
  try {
    const material = await crypto.subtle.importKey("raw", encoded, "PBKDF2", false, ["deriveBits"])
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations }, material, 256)
    return new Uint8Array(bits)
  } finally {
    encoded.fill(0)
    saltBytes.fill(0)
  }
}

/** Domain-separated grant digest. Salt stays out of the grant row. */
export async function spendPassphraseDigestFromKey(salt: Uint8Array, key: Uint8Array<ArrayBuffer>): Promise<string> {
  const payload = new Uint8Array(salt.length + key.length)
  payload.set(salt, 0)
  payload.set(key, salt.length)
  try {
    return bytesToHex(new Uint8Array(await crypto.subtle.digest("SHA-256", payload)))
  } finally {
    payload.fill(0)
  }
}

export async function spendPassphraseDigest(passphrase: string, salt: Uint8Array): Promise<string> {
  const key = await deriveSpendPassphraseKey(passphrase, salt)
  try {
    return await spendPassphraseDigestFromKey(salt, key)
  } finally {
    key.fill(0)
  }
}

function sealedAdditionalData(version: number, salt: Uint8Array): Uint8Array {
  const out = new Uint8Array(1 + salt.length)
  out[0] = version
  out.set(salt, 1)
  return out
}

/** Version 2 inner envelope: version || salt || iv || AES-GCM(share). */
export async function sealShare(share: Uint8Array, passphrase: string, salt: Uint8Array): Promise<Uint8Array> {
  const keyBytes = await deriveSpendPassphraseKey(normalizeSpendPassphrase(passphrase), salt)
  try {
    return await sealShareWithKey(share, salt, keyBytes)
  } finally {
    keyBytes.fill(0)
  }
}

export async function sealShareWithDerivedKey(share: Uint8Array, passphrase: string, salt: Uint8Array): Promise<Uint8Array> {
  const keyBytes = await deriveSpendPassphraseKey(normalizeSpendPassphrase(passphrase), salt)
  try {
    return await sealShareWithKey(share, salt, keyBytes)
  } finally {
    keyBytes.fill(0)
  }
}

export async function sealShareWithKey(share: Uint8Array, salt: Uint8Array, keyBytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  if (salt.length !== 16 || !share.length || share.length > 16_384) throw new Error("passphrase-rejected")
  const shareBytes = ownedBytes(share)
  const version = 2
  const aad = sealedAdditionalData(version, salt)
  try {
    const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt"])
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad as Uint8Array<ArrayBuffer> }, key, shareBytes))
    const out = new Uint8Array(1 + salt.length + iv.length + ciphertext.length)
    out[0] = version
    out.set(salt, 1)
    out.set(iv, 1 + salt.length)
    out.set(ciphertext, 1 + salt.length + iv.length)
    return out
  } finally {
    shareBytes.fill(0)
    aad.fill(0)
  }
}

export async function openSealedShare(sealed: Uint8Array, passphrase: string): Promise<Uint8Array> {
  if (sealed.length < 45 || sealed[0] !== 2) throw new Error("passphrase-rejected")
  const salt = sealed.subarray(1, 17)
  const iv = ownedBytes(sealed.subarray(17, 29))
  const ciphertext = ownedBytes(sealed.subarray(29))
  const version = sealed[0]
  const aad = sealedAdditionalData(version, salt)
  const keyBytes = await deriveSpendPassphraseKey(normalizeSpendPassphrase(passphrase), salt)
  try {
    const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"])
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: aad as Uint8Array<ArrayBuffer> }, key, ciphertext))
  } catch {
    throw new Error("passphrase-rejected")
  } finally {
    aad.fill(0)
    keyBytes.fill(0)
    iv.fill(0)
    ciphertext.fill(0)
  }
}

export function spendPassphraseSalt(saltHex: string): Uint8Array {
  const salt = hexToBytes(saltHex)
  if (salt.length !== 16) throw new Error("passphrase-rejected")
  return salt
}
