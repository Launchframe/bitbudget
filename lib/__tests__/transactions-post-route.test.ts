// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/db", () => ({
  prisma: {
    envelope: { findFirst: vi.fn() },
    transaction: { create: vi.fn() },
  },
}))
vi.mock("@/lib/btc-price", () => ({
  getBtcPriceForDate: vi.fn().mockResolvedValue(50000),
  usdToSats: vi.fn().mockReturnValue(1234),
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { POST } from "@/app/api/transactions/route"

const userId = "user_1"

function postRequest(body: Record<string, unknown>) {
  return new Request("http://localhost/api/transactions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as never
}

const baseBody = {
  date: "2026-01-15",
  payee: "Coffee Shop",
  amount: 4.5,
  type: "expense",
  envelopeId: "env_1",
  tags: [],
}

describe("POST /api/transactions excludeFromMainHistory", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue({ user: { id: userId } } as never)
    vi.mocked(prisma.envelope.findFirst).mockResolvedValue({ id: "env_1", userId } as never)
    vi.mocked(prisma.transaction.create).mockResolvedValue({
      id: "txn_1",
      userId,
      envelopeId: "env_1",
      date: new Date("2026-01-15T12:00:00Z"),
      payee: "Coffee Shop",
      amount: 4.5,
      type: "expense",
      tags: "[]",
      notes: null,
      satsAmount: 1234,
      recurringId: null,
      source: "manual",
      excludeFromMainHistory: true,
      fundingBatchId: null,
      createdAt: new Date("2026-01-15T12:00:00Z"),
      updatedAt: new Date("2026-01-15T12:00:00Z"),
    } as never)
  })

  it("persists excludeFromMainHistory true for manual skip-rule creates", async () => {
    const res = await POST(
      postRequest({ ...baseBody, excludeFromMainHistory: true }),
    )
    expect(res.status).toBe(201)
    const createArg = vi.mocked(prisma.transaction.create).mock.calls[0]?.[0]
    expect(createArg?.data.excludeFromMainHistory).toBe(true)
  })

  it("rejects non-boolean excludeFromMainHistory", async () => {
    const res = await POST(
      postRequest({ ...baseBody, excludeFromMainHistory: 1 }),
    )
    expect(res.status).toBe(400)
    const json = (await res.json()) as { error: string }
    expect(json.error).toMatch(/boolean/)
  })
})