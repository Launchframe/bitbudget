// @vitest-environment node
import { describe, expect, it } from "vitest"
import {
  assertNoPlaintextOnEncryptedSaleRow,
  assertRunwayWriteAllowed,
  userRequiresRunwayClientEncryption,
} from "@/lib/runway-server-write-guard"
import { CLIENT_PAYLOAD_ENCRYPTION_VERSION } from "@/lib/client-encrypted-payload"
import { PRIVACY_TIER_FULL_E2EE } from "@/lib/privacy-tier"

describe("runway-server-write-guard", () => {
  it("requires encryption for full_e2ee users without ciphertext", () => {
    expect(
      userRequiresRunwayClientEncryption({ privacyTier: PRIVACY_TIER_FULL_E2EE, publicKey: null }),
    ).toBe(true)
    const denial = assertRunwayWriteAllowed(
      { privacyTier: PRIVACY_TIER_FULL_E2EE, publicKey: null },
      { phase: "runway" },
    )
    expect(denial.ok).toBe(false)
  })

  it("rejects plaintext proceeds on encrypted sale rows", () => {
    const res = assertNoPlaintextOnEncryptedSaleRow(CLIENT_PAYLOAD_ENCRYPTION_VERSION, {
      status: "linked",
      proceedsUsd: 1234,
    })
    expect(res.ok).toBe(false)
  })
})