// @vitest-environment node
import { webcrypto } from "node:crypto"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import {
  deriveAsymmetricSeed,
  generateKeyPairFromSeed,
  publicKeyToHex,
} from "@/lib/crypto"
import { sealJsonForUser } from "@/lib/transaction-tier-router"

const { create, update } = vi.hoisted(() => ({
  create: vi.fn(),
  update: vi.fn(),
}))

vi.mock("@/lib/db", () => ({
  prisma: {
    approvedReceiptSender: { findFirst: vi.fn().mockResolvedValue(null) },
    pendingSenderReview: {
      findFirst: vi.fn().mockResolvedValue(null),
      create,
      update,
    },
  },
}))

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

describe("inbound email privacy helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("seals statement transactions JSON to the user public key", async () => {
    const seed = await deriveAsymmetricSeed("inbound-email", "salt")
    const publicKeyHex = publicKeyToHex(generateKeyPairFromSeed(seed).publicKey)
    const txs = [{ payee: "Store", amount: -12, date: "2026-01-01", notes: null }]
    const sealed = sealJsonForUser(publicKeyHex, txs)
    expect(sealed).not.toContain("Store")
    expect(sealed).not.toContain("-12")
  })

  it("queueSenderForReview omits sample payee/amount fields", async () => {
    const { queueSenderForReview } = await import("@/lib/inbound-email-sender-queue")
    await queueSenderForReview("merchant@example.com")
    expect(create).toHaveBeenCalledWith({
      data: { senderAddress: "merchant@example.com" },
    })
    const data = create.mock.calls[0]![0].data as Record<string, unknown>
    expect(data).not.toHaveProperty("samplePayee")
    expect(data).not.toHaveProperty("sampleAmount")
  })
})