// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/cron-auth", () => ({
  cronAuthFailureResponse: vi.fn(() => null),
}))
vi.mock("@/lib/run-cron", () => ({
  runCron: vi.fn(async (_name: string, fn: () => Promise<unknown>) => {
    const { NextResponse } = await import("next/server")
    const result = await fn()
    return NextResponse.json(result)
  }),
}))
vi.mock("web-push", () => ({
  default: {
    setVapidDetails: vi.fn(),
    sendNotification: vi.fn(),
  },
}))
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findMany: vi.fn() },
    pushSubscription: { delete: vi.fn() },
    cronRun: { create: vi.fn(), update: vi.fn() },
  },
}))

import { prisma } from "@/lib/db"
import { GET } from "@/app/api/cron/reminders/route"
import { PRIVACY_TIER_FULL_E2EE } from "@/lib/privacy-tier"

describe("reminders cron vs synthetic/future createdAt", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = "pub"
    process.env.VAPID_PRIVATE_KEY = "priv"
  })

  it("excludes full_e2ee users from createdAt-based nudge queries", async () => {
    vi.mocked(prisma.user.findMany).mockResolvedValue([] as never)
    const req = new Request("http://localhost/api/cron/reminders", {
      headers: { authorization: "Bearer test" },
    })
    await GET(req as never)
    const call = vi.mocked(prisma.user.findMany).mock.calls[0]?.[0] as {
      where?: { privacyTier?: { not: string } }
    }
    expect(call?.where?.privacyTier?.not).toBe(PRIVACY_TIER_FULL_E2EE)
  })

  it("counts only plaintext Transaction rows created today (no encryptionVersion filter)", async () => {
    vi.mocked(prisma.user.findMany).mockResolvedValue([
      {
        id: "u1",
        reminderTime: `${new Date().getHours()}:00`,
        pushSubscriptions: [
          { id: "s1", endpoint: "https://x", p256dh: "a", auth: "b" },
        ],
        _count: { transactions: 0 },
      },
    ] as never)

    const req = new Request("http://localhost/api/cron/reminders", {
      headers: { authorization: "Bearer test" },
    })
    await GET(req as never)
    const countFilter = (
      vi.mocked(prisma.user.findMany).mock.calls[0]?.[0] as {
        select?: { _count?: { select?: { transactions?: { where?: Record<string, unknown> } } } }
      }
    )?.select?._count?.select?.transactions?.where
    expect(countFilter?.encryptionVersion).toBeUndefined()
    expect(countFilter?.createdAt).toBeDefined()
  })
})