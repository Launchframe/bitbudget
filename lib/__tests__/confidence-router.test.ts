import { describe, expect, it, vi, beforeEach } from "vitest"
import { routeByConfidence } from "@/lib/confidence-router"

vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    envelope: { findFirst: vi.fn() },
    transaction: { create: vi.fn() },
    pendingTransaction: { create: vi.fn() },
    encryptedTransaction: { create: vi.fn() },
    encryptedPendingTransaction: { create: vi.fn() },
  },
}))

vi.mock("@/lib/server-encrypt", () => ({
  encryptFieldForUser: vi.fn(
    (text: string | null | undefined, publicKeyHex: string | null | undefined) =>
      text && publicKeyHex ? `enc:${text}` : null,
  ),
}))

describe("routeByConfidence", () => {
  it("routes high confidence to live", () => {
    expect(routeByConfidence(0.76)).toBe("live")
    expect(routeByConfidence(1)).toBe("live")
  })
  it("routes low confidence to pending", () => {
    expect(routeByConfidence(0.74)).toBe("pending")
    expect(routeByConfidence(0)).toBe("pending")
  })
})

describe("routeTransaction", () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it("creates live transaction when confidence high and envelope set", async () => {
    const { prisma } = await import("@/lib/db")
    const { routeTransaction } = await import("@/lib/confidence-router")
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      publicKey: "pk",
      privacyTier: "standard",
    } as never)
    vi.mocked(prisma.envelope.findFirst).mockResolvedValue({
      id: "env1",
    } as never)
    vi.mocked(prisma.transaction.create).mockResolvedValue({
      id: "t1",
    } as never)

    const out = await routeTransaction("u1", {
      payee: "Store",
      amount: 10,
      date: new Date("2025-01-01"),
      confidence: 0.9,
      source: "email_forward",
      suggestedEnvelopeId: "env1",
    })

    expect(out.route).toBe("live")
    expect(out.id).toBe("t1")
    expect(prisma.transaction.create).toHaveBeenCalled()
    expect(prisma.pendingTransaction.create).not.toHaveBeenCalled()
  })

  it("creates pending when confidence low", async () => {
    const { prisma } = await import("@/lib/db")
    const { routeTransaction } = await import("@/lib/confidence-router")
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      publicKey: null,
      privacyTier: "standard",
    } as never)
    vi.mocked(prisma.pendingTransaction.create).mockResolvedValue({
      id: "p1",
    } as never)

    const out = await routeTransaction("u1", {
      payee: "",
      amount: 10,
      date: new Date("2025-01-01"),
      confidence: 0.4,
      source: "plaid",
      suggestedEnvelopeId: null,
    })

    expect(out.route).toBe("pending")
    expect(prisma.pendingTransaction.create).toHaveBeenCalled()
  })

  it("routes to pending when high confidence but no envelope", async () => {
    const { prisma } = await import("@/lib/db")
    const { routeTransaction } = await import("@/lib/confidence-router")
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      publicKey: "pk",
      privacyTier: "standard",
    } as never)
    vi.mocked(prisma.pendingTransaction.create).mockResolvedValue({
      id: "p2",
    } as never)

    const out = await routeTransaction("u1", {
      payee: "Store",
      amount: 20,
      date: new Date("2025-01-01"),
      confidence: 0.9,
      source: "plaid",
      suggestedEnvelopeId: null,
    })

    expect(out.route).toBe("pending")
    expect(prisma.transaction.create).not.toHaveBeenCalled()
    expect(prisma.pendingTransaction.create).toHaveBeenCalled()
  })

  it("routes to pending when suggested envelope does not belong to user", async () => {
    const { prisma } = await import("@/lib/db")
    const { routeTransaction } = await import("@/lib/confidence-router")
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      publicKey: "pk",
      privacyTier: "standard",
    } as never)
    vi.mocked(prisma.envelope.findFirst).mockResolvedValue(null as never)
    vi.mocked(prisma.pendingTransaction.create).mockResolvedValue({
      id: "p-env",
    } as never)

    const out = await routeTransaction("u1", {
      payee: "Store",
      amount: 10,
      date: new Date("2025-01-01"),
      confidence: 0.9,
      source: "email_forward",
      suggestedEnvelopeId: "env-other-user",
    })

    expect(out.route).toBe("pending")
    expect(prisma.transaction.create).not.toHaveBeenCalled()
    expect(prisma.pendingTransaction.create).toHaveBeenCalled()
    // Foreign envelope reference must be cleared so the review UI doesn't
    // try to display an envelope that belongs to a different user.
    const call = vi.mocked(prisma.pendingTransaction.create).mock.calls[0][0]
    expect(call.data.suggestedEnvelopeId).toBeNull()
  })

  it("uses encrypted payee/notes when user has publicKey", async () => {
    const { prisma } = await import("@/lib/db")
    const { encryptFieldForUser } = await import("@/lib/server-encrypt")
    const { routeTransaction } = await import("@/lib/confidence-router")
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      publicKey: "mypk",
      privacyTier: "standard",
    } as never)
    vi.mocked(prisma.envelope.findFirst).mockResolvedValue({
      id: "env1",
    } as never)
    vi.mocked(prisma.transaction.create).mockResolvedValue({ id: "t2" } as never)

    await routeTransaction("u1", {
      payee: "Coffee Shop",
      amount: 5,
      date: new Date("2025-01-01"),
      notes: "morning coffee",
      confidence: 0.9,
      source: "email_forward",
      suggestedEnvelopeId: "env1",
    })

    expect(encryptFieldForUser).toHaveBeenCalledWith("Coffee Shop", "mypk")
    expect(encryptFieldForUser).toHaveBeenCalledWith("morning coffee", "mypk")
    const call = vi.mocked(prisma.transaction.create).mock.calls[0][0]
    expect(call.data.payee).toBe("enc:Coffee Shop")
    expect(call.data.notes).toBe("enc:morning coffee")
  })

  it("throws when user has no publicKey and payee/notes are present", async () => {
    const { prisma } = await import("@/lib/db")
    const { EncryptionSetupRequiredError, routeTransaction } = await import(
      "@/lib/confidence-router"
    )
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      publicKey: null,
      privacyTier: "standard",
    } as never)

    await expect(
      routeTransaction("u1", {
        payee: "Gas Station",
        amount: 40,
        date: new Date("2025-01-01"),
        notes: "fill up",
        confidence: 0.3,
        source: "sms",
        suggestedEnvelopeId: null,
      }),
    ).rejects.toBeInstanceOf(EncryptionSetupRequiredError)
    expect(prisma.pendingTransaction.create).not.toHaveBeenCalled()
  })

  it("defaults tags to '[]' when not provided", async () => {
    const { prisma } = await import("@/lib/db")
    const { routeTransaction } = await import("@/lib/confidence-router")
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      publicKey: "pk",
      privacyTier: "standard",
    } as never)
    vi.mocked(prisma.envelope.findFirst).mockResolvedValue({ id: "env2" } as never)
    vi.mocked(prisma.transaction.create).mockResolvedValue({ id: "t3" } as never)

    await routeTransaction("u1", {
      payee: "Market",
      amount: 15,
      date: new Date("2025-01-01"),
      confidence: 0.9,
      source: "receipt_scan",
      suggestedEnvelopeId: "env2",
    })

    const call = vi.mocked(prisma.transaction.create).mock.calls[0][0]
    expect(call.data.tags).toBe("[]")
  })

  it("full_e2ee live ingest writes EncryptedTransaction only (no plaintext Transaction row)", async () => {
    const { webcrypto } = await import("node:crypto")
    if (!globalThis.crypto) {
      globalThis.crypto = webcrypto as unknown as Crypto
    }
    const {
      deriveAsymmetricSeed,
      encryptFieldAsymmetric,
      generateKeyPairFromSeed,
      hexToPublicKey,
      publicKeyToHex,
    } = await import("@/lib/crypto")
    const seed = await deriveAsymmetricSeed("plaid-pass", "plaid-salt")
    const { publicKey } = generateKeyPairFromSeed(seed)
    const pkHex = publicKeyToHex(publicKey)

    const { prisma } = await import("@/lib/db")
    const { encryptFieldForUser } = await import("@/lib/server-encrypt")
    const { routeTransaction } = await import("@/lib/confidence-router")
    vi.mocked(encryptFieldForUser).mockImplementation((text, pk) => {
      if (!text || !pk) return null
      return encryptFieldAsymmetric(text, hexToPublicKey(pk))
    })
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      publicKey: pkHex,
      privacyTier: "full_e2ee",
    } as never)
    vi.mocked(prisma.envelope.findFirst).mockResolvedValue({ id: "env1" } as never)
    vi.mocked(prisma.encryptedTransaction.create).mockResolvedValue({
      id: "11111111-1111-4111-8111-111111111111",
    } as never)

    await routeTransaction("u1", {
      payee: "Whole Foods",
      amount: 42.5,
      date: new Date("2026-03-01"),
      confidence: 0.95,
      source: "plaid",
      suggestedEnvelopeId: "env1",
      category: "FOOD",
      plaidTransactionId: "tx_abc",
    })

    expect(prisma.transaction.create).not.toHaveBeenCalled()
    const call = vi.mocked(prisma.encryptedTransaction.create).mock.calls[0]![0]!
    const data = call.data as { encryptedPayload: string }
    expect(data.encryptedPayload).not.toContain("Whole Foods")
    expect(data.encryptedPayload).not.toContain("FOOD")
    expect(data.encryptedPayload).not.toContain("42.5")
  })
})
