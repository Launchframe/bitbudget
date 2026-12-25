// @vitest-environment node
import { webcrypto } from "node:crypto"
import { beforeAll, describe, expect, it } from "vitest"
import {
  deriveAsymmetricSeed,
  encryptFieldAsymmetric,
  generateKeyPairFromSeed,
} from "@/lib/crypto"
import { CLIENT_PAYLOAD_ENCRYPTION_VERSION } from "@/lib/client-encrypted-payload"
import {
  parsePendingSaleCreateBody,
  parsePendingSaleUpdateBody,
  pendingSaleUpdateError,
} from "@/lib/pending-sale"

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

describe("pending-sale encrypted bodies", () => {
  let encryptedBody: Record<string, unknown>

  beforeAll(async () => {
    const { publicKey } = generateKeyPairFromSeed(
      await deriveAsymmetricSeed("pending-sale", "salt"),
    )
    encryptedBody = {
      encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION,
      encryptedPayload: encryptFieldAsymmetric(
        JSON.stringify({ sats: 1, markPriceUsd: 1, proceedsUsd: null, linkedTransactionId: null }),
        publicKey,
      ),
    }
  })

  it("accepts encrypted-only create bodies", () => {
    const parsed = parsePendingSaleCreateBody(encryptedBody)
    expect(parsed.ok).toBe(true)
  })

  it("accepts encrypted status patches without plaintext proceeds", () => {
    const parsed = parsePendingSaleUpdateBody({
      ...encryptedBody,
      status: "linked",
    })
    expect(parsed.ok).toBe(true)
    const err = pendingSaleUpdateError(
      { status: "cash_on_the_way", proceedsUsd: null },
      parsed.ok ? parsed.value : {},
      { encrypted: true },
    )
    expect(err).toBeNull()
  })
})