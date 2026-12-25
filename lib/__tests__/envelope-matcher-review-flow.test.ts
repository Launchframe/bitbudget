// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest"

const mappingStore = new Set<string>()

vi.mock("@/lib/db", () => ({
  prisma: {
    payeeEnvelopeMapping: {
      findFirst: vi.fn(async ({ where }) => {
        const hit = where.payeeHash.in.find((h: string) => mappingStore.has(h))
        return hit ? { envelopeId: "env-amazon", count: 1 } : null
      }),
      upsert: vi.fn(async ({ where, create }) => {
        mappingStore.add(where.userId_payeeHash.payeeHash)
        return create
      }),
    },
    payeeDisplayAlias: {
      findMany: vi.fn(async () => []),
      upsert: vi.fn(),
    },
  },
}))

import {
  matchByHistory,
  recordPayeeAliasAndMapping,
  payeeMatchHashes,
} from "@/lib/envelope-matcher"

describe("pending review save → auto-match", () => {
  beforeEach(() => {
    mappingStore.clear()
    vi.clearAllMocks()
  })

  it("matches a later AMZN import after user saved Amazon mapping", async () => {
    await recordPayeeAliasAndMapping("user-1", "AMZN MKTP US", "Amazon", "env-amazon")

    const overlap = payeeMatchHashes("AMZN Mktp US").some((h) =>
      mappingStore.has(h),
    )
    expect(overlap).toBe(true)

    const match = await matchByHistory("user-1", "AMZN Mktp US*4521")
    expect(match).toEqual({ envelopeId: "env-amazon", confidence: 0.92 })
  })
})