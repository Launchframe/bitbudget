import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto"

export const SERVER_SECRET_PREFIX = "enc:v1:"

const ALGO = "aes-256-gcm"
const IV_LEN = 12
const TAG_LEN = 16

export class ServerTokenCryptoConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ServerTokenCryptoConfigError"
  }
}

function isProduction(): boolean {
  return process.env.NODE_ENV === "production"
}

function devFallbackKey(): Buffer {
  return scryptSync("bitbudget-plaid-token-dev-only", "plaid-token-salt", 32)
}

function resolveKey(): Buffer {
  const raw = process.env.PLAID_TOKEN_ENCRYPTION_KEY?.trim()
  if (raw) {
    const key = Buffer.from(raw, "base64")
    if (key.length !== 32) {
      throw new ServerTokenCryptoConfigError(
        "PLAID_TOKEN_ENCRYPTION_KEY must be 32 bytes, base64-encoded",
      )
    }
    return key
  }
  if (isProduction()) {
    throw new ServerTokenCryptoConfigError(
      "PLAID_TOKEN_ENCRYPTION_KEY is required in production",
    )
  }
  return devFallbackKey()
}

/** App-level AEAD for server-held secrets (e.g. Plaid access tokens). */
export function encryptServerSecret(plaintext: string): string {
  if (!plaintext) return plaintext
  const key = resolveKey()
  try {
    const iv = randomBytes(IV_LEN)
    const cipher = createCipheriv(ALGO, key, iv)
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()])
    const tag = cipher.getAuthTag()
    const blob = Buffer.concat([iv, tag, ciphertext]).toString("base64url")
    return `${SERVER_SECRET_PREFIX}${blob}`
  } finally {
    key.fill(0)
  }
}

/**
 * Decrypts `enc:v1:` values; returns legacy plaintext unchanged for rollout.
 */
export function decryptServerSecret(stored: string): string {
  if (!stored.startsWith(SERVER_SECRET_PREFIX)) {
    return stored
  }
  const key = resolveKey()
  try {
    const payload = Buffer.from(stored.slice(SERVER_SECRET_PREFIX.length), "base64url")
    if (payload.length <= IV_LEN + TAG_LEN) {
      throw new Error("Invalid encrypted token envelope")
    }
    const iv = payload.subarray(0, IV_LEN)
    const tag = payload.subarray(IV_LEN, IV_LEN + TAG_LEN)
    const ciphertext = payload.subarray(IV_LEN + TAG_LEN)
    const decipher = createDecipheriv(ALGO, key, iv)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8")
  } finally {
    key.fill(0)
  }
}