// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

const recordPayeeMappingByHashes = vi.fn()
const confirmEncrypted = vi.fn()

vi.mock("@/lib/envelope-matcher", () => ({
  recordPayeeMappingByHashes: (...args: unknown[]) => recordPayeeMappingByHashes(...args),
}))
vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => ({ user: { id: "u1" } })),
}))
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: vi.fn().mockResolvedValue({ privacyTier: "full_e2ee" }) },
    encryptedPendingTransaction: {
      findFirst: vi.fn().mockResolvedValue({ id: "p1" }),
    },
  },
}))
vi.mock("@/lib/pending-transaction-confirm", () => ({
  confirmEncryptedPendingTransactionAtomic: (...args: unknown[]) => confirmEncrypted(...args),
  confirmPendingTransactionAtomic: vi.fn(),
}))

import { POST } from "@/app/api/pending-transactions/confirm/route"

describe("POST /api/pending-transactions/confirm full_e2ee", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    confirmEncrypted.mockResolvedValue({
      id: "t1",
      encryptedPayload: "x".repeat(80),
      encryptionVersion: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })
  })

  it("rejects plaintext payee alias fields and does not record mappings", async () => {
    const res = await POST(
      new Request("http://localhost/api/pending-transactions/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: "p1",
          encryptedPayload: "a".repeat(64),
          encryptionVersion: 1,
          payeePlain: "Plain Payee",
          sourcePayeePlain: "Plain Source",
        }),
      }) as never,
    )
    expect(res.status).toBe(400)
    expect(confirmEncrypted).not.toHaveBeenCalled()
    expect(recordPayeeMappingByHashes).not.toHaveBeenCalled()
  })

  it("confirms encrypted pending without payee mapping side effects", async () => {
    const res = await POST(
      new Request("http://localhost/api/pending-transactions/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: "p1",
          encryptedPayload: "a".repeat(64),
          encryptionVersion: 1,
        }),
      }) as never,
    )
    expect(res.status).toBe(201)
    expect(confirmEncrypted).toHaveBeenCalled()
    expect(recordPayeeMappingByHashes).not.toHaveBeenCalled()
  })
})