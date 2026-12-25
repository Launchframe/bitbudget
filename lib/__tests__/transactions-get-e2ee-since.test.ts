// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

const listEncrypted = vi.fn()

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => ({ user: { id: "u-e2ee" } })),
}))
vi.mock("@/lib/db", () => ({
  prisma: {
    user: {
      findUnique: vi.fn().mockResolvedValue({ privacyTier: "full_e2ee" }),
    },
    transaction: { findMany: vi.fn() },
  },
}))
vi.mock("@/lib/transaction-tier-router", () => ({
  listEncryptedTransactionsForUser: (...args: unknown[]) => listEncrypted(...args),
}))

import { NextRequest } from "next/server"
import { GET } from "@/app/api/transactions/route"

describe("GET /api/transactions full_e2ee ?since=", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    listEncrypted.mockResolvedValue([
      {
        id: "enc-1",
        encryptedPayload: "cipher",
        encryptionVersion: 1,
        createdAt: new Date("2026-12-25T00:00:00.000Z"),
        updatedAt: new Date("2026-12-25T00:00:00.000Z"),
      },
    ])
  })

  it("returns encrypted rows without applying ?since= filter (synthetic UTC-midnight updatedAt)", async () => {
    const req = new NextRequest(
      "http://localhost/api/transactions?since=2026-12-25T15:30:00.000Z",
    )
    const res = await GET(req)
    expect(res.status).toBe(200)
    expect(listEncrypted).toHaveBeenCalledWith("u-e2ee")
    expect(listEncrypted).toHaveBeenCalledTimes(1)
    const body = (await res.json()) as { id: string }[]
    expect(body).toHaveLength(1)
    expect(body[0]!.id).toBe("enc-1")
  })
})