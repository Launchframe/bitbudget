// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/db", () => ({
  prisma: {
    $transaction: vi.fn(),
    envelope: { findMany: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}))
vi.mock("@/lib/ensure-system-savings-envelope", () => ({
  ensureSystemSavingsEnvelope: vi.fn().mockResolvedValue({ id: "sav" }),
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { POST } from "@/app/api/envelopes/sync/route"

const userId = "user_sync"

function postSync(body: Record<string, unknown>) {
  return new Request("http://localhost/api/envelopes/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as never
}

describe("POST /api/envelopes/sync", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue({ user: { id: userId } } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      publicKey: null,
      encryptedPrivacyKey: null,
    } as never)
  })

  it("creates envelopes with nameHash after migration", async () => {
    const createMock = vi.fn().mockResolvedValue({
      id: "env_new",
      name: "Rent",
      nameHash: "digest_rent",
      userId,
      color: "#F7931A",
      icon: null,
      monthlyAllotment: 100,
      archived: false,
      systemRole: null,
    })
    vi.mocked(prisma.$transaction).mockImplementation(async (fn) => {
      const tx = {
        envelope: {
          findMany: vi.fn().mockResolvedValue([
            { id: "sav", systemRole: "savings", name: "Savings", nameHash: "h_sav" },
          ]),
          update: vi.fn(),
          create: createMock,
          findUniqueOrThrow: vi.fn(),
          deleteMany: vi.fn(),
        },
        transaction: { count: vi.fn().mockResolvedValue(0) },
        recurringTransaction: { count: vi.fn().mockResolvedValue(0) },
        pendingTransaction: { updateMany: vi.fn() },
        payeeEnvelopeMapping: { deleteMany: vi.fn() },
        transactionShortcut: { deleteMany: vi.fn() },
      }
      return fn(tx as never)
    })

    const res = await POST(
      postSync({
        envelopes: [
          {
            name: "Rent",
            nameHash: "digest_rent",
            color: "#F7931A",
            monthlyAllotment: 100,
          },
        ],
      }),
    )
    expect(res.status).toBe(200)
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: "Rent",
          nameHash: "digest_rent",
        }),
      }),
    )
  })
})