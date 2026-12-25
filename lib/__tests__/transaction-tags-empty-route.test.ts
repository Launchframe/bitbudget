// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    envelope: { findFirst: vi.fn() },
    transaction: { create: vi.fn(), update: vi.fn(), findFirst: vi.fn() },
  },
}))
vi.mock("@/lib/btc-price", () => ({
  getBtcPriceForDate: vi.fn().mockResolvedValue(50_000),
  usdToSats: vi.fn().mockReturnValue(1000),
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { encryptFieldAsymmetric, generateKeyPairFromSeed, publicKeyToHex } from "@/lib/crypto"
import { POST, PUT } from "@/app/api/transactions/route"

describe("POST /api/transactions encrypted account tags", () => {
  const userId = "user_enc"
  const seed = new Uint8Array(32).fill(3)
  const { publicKey } = generateKeyPairFromSeed(seed)
  const pubHex = publicKeyToHex(publicKey)

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue({ user: { id: userId } } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      privacyTier: "standard",
      publicKey: pubHex,
      encryptedPrivacyKey: "wrapped",
    } as never)
    vi.mocked(prisma.envelope.findFirst).mockResolvedValue({ id: "env1" } as never)
    vi.mocked(prisma.transaction.create).mockResolvedValue({
      id: "t1",
      userId,
      envelopeId: "env1",
      date: new Date("2026-01-01"),
      payee: "x",
      amount: 10,
      type: "expense",
      tags: "[]",
      notes: null,
      satsAmount: 1000,
      source: "manual",
      excludeFromMainHistory: false,
      fundingBatchId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
  })

  it("accepts tags: [] for encrypted accounts", async () => {
    const sealedPayee = encryptFieldAsymmetric("Coffee", publicKey)
    const res = await POST(
      new Request("http://localhost/api/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: "2026-01-01",
          payee: sealedPayee,
          amount: 10,
          type: "expense",
          envelopeId: "env1",
          tags: [],
        }),
      }) as never,
    )
    expect(res.status).toBe(201)
    const createArg = vi.mocked(prisma.transaction.create).mock.calls[0]?.[0] as {
      data: { tags: string }
    }
    expect(createArg.data.tags).toBe("[]")
  })

  it("accepts tags: [] on PUT for encrypted accounts", async () => {
    const sealedPayee = encryptFieldAsymmetric("Coffee", publicKey)
    vi.mocked(prisma.transaction.findFirst).mockResolvedValue({
      id: "t1",
      userId,
      envelopeId: "env1",
    } as never)
    vi.mocked(prisma.transaction.update).mockResolvedValue({
      id: "t1",
      userId,
      envelopeId: "env1",
      date: new Date("2026-01-01"),
      payee: sealedPayee,
      amount: 10,
      type: "expense",
      tags: "[]",
      notes: null,
      satsAmount: 1000,
      source: "manual",
      excludeFromMainHistory: false,
      fundingBatchId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    const res = await PUT(
      new Request("http://localhost/api/transactions", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: "t1",
          payee: sealedPayee,
          tags: [],
        }),
      }) as never,
    )
    expect(res.status).toBe(200)
    const updateArg = vi.mocked(prisma.transaction.update).mock.calls[0]?.[0] as {
      data: { tags: string }
    }
    expect(updateArg.data.tags).toBe("[]")
  })
})