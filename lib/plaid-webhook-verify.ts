import { createHash, createHmac, createPublicKey, timingSafeEqual, verify } from "crypto"
import { plaidClient } from "@/lib/plaid"
import { isE2eTestApiEnabled } from "@/lib/e2e-api-guard"

const JWT_PARTS = 3
const MAX_IAT_SKEW_SEC = 5 * 60

type PlaidJwk = {
  alg?: string
  crv?: string
  kid?: string
  kty?: string
  use?: string
  x?: string
  y?: string
}

const verificationKeyCache = new Map<string, PlaidJwk>()

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/")
  const padLen = (4 - (padded.length % 4)) % 4
  return Buffer.from(padded + "=".repeat(padLen), "base64")
}

function decodeJwtPart(part: string): Record<string, unknown> {
  const json = base64UrlDecode(part).toString("utf8")
  return JSON.parse(json) as Record<string, unknown>
}

function sha256Hex(body: string | Buffer): string {
  return createHash("sha256").update(body).digest("hex")
}

export function isPlaidE2eHmacVerificationEnabled(): boolean {
  if (process.env.VERCEL_ENV === "production") return false
  if (process.env.PLAID_WEBHOOK_ALLOW_E2E_HMAC === "true") return true
  return isE2eTestApiEnabled()
}

function verifyE2eHmac(rawBody: string, signatureHeader: string, secret: string): boolean {
  const expectedHmac = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")
  const received = Buffer.from(signatureHeader, "utf8")
  const expected = Buffer.from(expectedHmac, "utf8")
  if (received.length !== expected.length) return false
  try {
    return timingSafeEqual(received, expected)
  } catch {
    return false
  }
}

async function plaidVerificationJwk(kid: string): Promise<PlaidJwk | null> {
  const cached = verificationKeyCache.get(kid)
  if (cached) return cached
  try {
    const res = await plaidClient.webhookVerificationKeyGet({ key_id: kid })
    const key = res.data.key as PlaidJwk
    if (key?.kid) verificationKeyCache.set(key.kid, key)
    return key ?? null
  } catch {
    return null
  }
}

function verifyEs256(jwt: string, jwk: PlaidJwk): Record<string, unknown> | null {
  const parts = jwt.split(".")
  if (parts.length !== JWT_PARTS) return null
  const [headerB64, payloadB64, sigB64] = parts
  if (!headerB64 || !payloadB64 || !sigB64) return null

  const header = decodeJwtPart(headerB64)
  if (header.alg !== "ES256") return null

  let publicKey
  try {
    publicKey = createPublicKey({ key: jwk, format: "jwk" })
  } catch {
    return null
  }

  const signingInput = `${headerB64}.${payloadB64}`
  const signature = base64UrlDecode(sigB64)
  const ok = verify("sha256", signature, publicKey, Buffer.from(signingInput, "utf8"))
  if (!ok) return null

  return decodeJwtPart(payloadB64)
}

/**
 * Verify a Plaid webhook. Production uses ES256 JWT + body SHA-256.
 * E2E/dev may use HMAC when `PLAID_WEBHOOK_ALLOW_E2E_HMAC` or E2E_TEST is enabled (never on Vercel production).
 */
export async function verifyPlaidWebhook(
  rawBody: string,
  signatureHeader: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const trimmed = signatureHeader.trim()
  if (!trimmed) {
    return { ok: false, status: 400, error: "Invalid Plaid webhook: missing signature" }
  }

  if (isPlaidE2eHmacVerificationEnabled()) {
    const secret = process.env.PLAID_WEBHOOK_SECRET?.trim()
    if (secret && verifyE2eHmac(rawBody, trimmed, secret)) {
      return { ok: true }
    }
  }

  const parts = trimmed.split(".")
  if (parts.length !== JWT_PARTS) {
    return { ok: false, status: 401, error: "Invalid Plaid webhook signature" }
  }

  const header = decodeJwtPart(parts[0]!)
  const kid = typeof header.kid === "string" ? header.kid : null
  if (!kid) {
    return { ok: false, status: 401, error: "Invalid Plaid webhook signature" }
  }

  const jwk = await plaidVerificationJwk(kid)
  if (!jwk) {
    return { ok: false, status: 401, error: "Invalid Plaid webhook signature" }
  }

  const payload = verifyEs256(trimmed, jwk)
  if (!payload) {
    return { ok: false, status: 401, error: "Invalid Plaid webhook signature" }
  }

  const bodyHash = typeof payload.request_body_sha256 === "string" ? payload.request_body_sha256 : ""
  if (!bodyHash || bodyHash !== sha256Hex(rawBody)) {
    return { ok: false, status: 401, error: "Invalid Plaid webhook signature" }
  }

  const iat = typeof payload.iat === "number" ? payload.iat : Number(payload.iat)
  if (!Number.isFinite(iat)) {
    return { ok: false, status: 401, error: "Invalid Plaid webhook signature" }
  }
  const nowSec = Math.floor(Date.now() / 1000)
  if (iat < nowSec - MAX_IAT_SKEW_SEC || iat > nowSec + 60) {
    return { ok: false, status: 401, error: "Invalid Plaid webhook signature" }
  }

  return { ok: true }
}