// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/db", () => ({
  prisma: {
    accountRule: { create: vi.fn(), updateMany: vi.fn(), findFirst: vi.fn() },
  },
}))

import { NextRequest } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { PATCH, POST } from "@/app/api/account-rules/route"

const userId = "user_1"

describe("POST /api/account-rules validation", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue({ user: { id: userId } } as never)
    vi.mocked(prisma.accountRule.create).mockResolvedValue({
      id: "rule_1",
      userId,
      type: "skip",
      trigger: "on_import",
      priority: 0,
      enabled: true,
      conditions: [],
      actions: [{ type: "exclude", params: {} }],
      templateId: null,
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z"),
    } as never)
  })

  it("rejects malformed conditions", async () => {
    const req = new Request("http://localhost/api/account-rules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "skip",
        trigger: "on_import",
        conditions: { field: "payee" },
        actions: [{ type: "exclude", params: {} }],
      }),
    })
    const res = await POST(req as never)
    expect(res.status).toBe(400)
    expect(prisma.accountRule.create).not.toHaveBeenCalled()
  })

  it("rejects non-integer priority", async () => {
    const req = new Request("http://localhost/api/account-rules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "skip",
        trigger: "on_import",
        priority: 1.2,
        conditions: [{ field: "payee", op: "contains", value: "ZELLE" }],
        actions: [{ type: "exclude", params: {} }],
      }),
    })
    const res = await POST(req as never)
    expect(res.status).toBe(400)
  })
})

describe("PATCH /api/account-rules priority", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue({ user: { id: userId } } as never)
    vi.mocked(prisma.accountRule.updateMany).mockResolvedValue({ count: 1 } as never)
    vi.mocked(prisma.accountRule.findFirst).mockResolvedValue({
      id: "rule_1",
      userId,
      type: "skip",
      trigger: "on_import",
      priority: 2,
      enabled: true,
      conditions: [],
      actions: [],
      templateId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
  })

  it("rejects non-integer priority on patch", async () => {
    const req = new NextRequest("http://localhost/api/account-rules?id=rule_1", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ priority: 2.7 }),
    })
    const res = await PATCH(req)
    expect(res.status).toBe(400)
    expect(prisma.accountRule.updateMany).not.toHaveBeenCalled()
  })
})