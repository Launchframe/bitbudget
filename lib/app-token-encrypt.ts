import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"

const PREFIX = "enc:v1:"

function encryptionKeyBytes(): Buffer {
  const raw = process.env.APP_DATA_ENCRYPTION_KEY?.trim()
  if (!raw) {
    throw new Error("APP_DATA_ENCRYPTION_KEY is not configured")
  }
  const buf = Buffer.from(raw, "base64")
  if (buf.length !== 32) {
    throw new Error("APP_DATA_ENCRYPTION_KEY must be 32 bytes (base64-encoded)")
  }
  return buf
}

export function looksLikeAppEncryptedToken(value: string): boolean {
  return value.startsWith(PREFIX)
}

export function isAppDataEncryptionKeyConfigured(): boolean {
  const raw = process.env.APP_DATA_ENCRYPTION_KEY?.trim()
  if (!raw) return false
  try {
    return Buffer.from(raw, "base64").length === 32
  } catch {
    return false
  }
}

export function encryptOAuthTokenAtRest(plaintext: string | null | undefined): string | null {
  if (plaintext == null || plaintext === "") return plaintext ?? null
  const key = encryptionKeyBytes()
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()
  const packed = Buffer.concat([ciphertext, tag]).toString("base64url")
  return `${PREFIX}${iv.toString("base64url")}:${packed}`
}

export function decryptOAuthTokenAtRest(stored: string | null | undefined): string | null {
  if (stored == null || stored === "") return stored ?? null
  if (!looksLikeAppEncryptedToken(stored)) return stored
  const key = encryptionKeyBytes()
  const rest = stored.slice(PREFIX.length)
  const colon = rest.indexOf(":")
  if (colon < 0) throw new Error("Invalid app-encrypted token")
  const iv = Buffer.from(rest.slice(0, colon), "base64url")
  const packed = Buffer.from(rest.slice(colon + 1), "base64url")
  if (packed.length < 16) throw new Error("Invalid app-encrypted token")
  const tag = packed.subarray(packed.length - 16)
  const ciphertext = packed.subarray(0, packed.length - 16)
  const decipher = createDecipheriv("aes-256-gcm", key, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8")
}