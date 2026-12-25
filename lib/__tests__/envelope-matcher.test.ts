// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

vi.mock("@/lib/db", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
    },
    payeeEnvelopeMapping: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      upsert: vi.fn(),
    },
    payeeDisplayAlias: {
      findMany: vi.fn(),
      upsert: vi.fn(),
    },
    envelope: {
      findMany: vi.fn(),
    },
  },
}))

import { prisma } from "@/lib/db"
import {
  normalizePayee,
  hashPayee,
  matchByHistory,
  matchEnvelope,
  recordPayeeMapping,
  recordPayeeAliasAndMapping,
  payeeMatchHashes,
} from "../envelope-matcher"

describe("normalizePayee", () => {
  it("lowercases and trims", () => {
    expect(normalizePayee("  Starbucks  ")).toBe("starbucks")
  })

  it("strips common suffixes", () => {
    expect(normalizePayee("TRADER JOE'S #123")).toBe("trader joe's")
  })

  it("collapses whitespace", () => {
    expect(normalizePayee("Blue   Bottle  Coffee")).toBe("blue bottle coffee")
  })
})

describe("hashPayee", () => {
  it("produces consistent hashes", () => {
    expect(hashPayee("starbucks")).toBe(hashPayee("starbucks"))
  })

  it("produces different hashes for different inputs", () => {
    expect(hashPayee("starbucks")).not.toBe(hashPayee("peets"))
  })

  it("returns a hex string", () => {
    expect(hashPayee("test")).toMatch(/^[0-9a-f]{64}$/)
  })
})

function mockUserPublicKey(pk: string | null = "pk-test") {
  vi.mocked(prisma.user.findUnique).mockResolvedValue({ publicKey: pk } as never)
}

describe("matchByHistory", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUserPublicKey()
    const aliasFind = prisma.payeeDisplayAlias.findMany as ReturnType<typeof vi.fn>
    aliasFind.mockResolvedValue([])
  })

  it("returns match with high confidence when mapping exists", async () => {
    const hashes = payeeMatchHashes("Starbucks")
    const mockFindFirst = prisma.payeeEnvelopeMapping.findFirst as ReturnType<typeof vi.fn>
    mockFindFirst.mockResolvedValue({
      envelopeId: "env-123",
      count: 5,
    })

    const result = await matchByHistory("user-1", "Starbucks")
    expect(result).toEqual({ envelopeId: "env-123", confidence: 0.92 })
    expect(mockFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: "user-1",
          payeeHash: { in: expect.arrayContaining(hashes) },
        }),
      }),
    )
  })

  it("matches AMZN statement text after Amazon was saved", async () => {
    const amazonHashes = payeeMatchHashes("Amazon")
    const amznHashes = payeeMatchHashes("AMZN Mktp US")
    const overlap = amazonHashes.filter((h) => amznHashes.includes(h))
    expect(overlap.length).toBeGreaterThan(0)

    const mockFindFirst = prisma.payeeEnvelopeMapping.findFirst as ReturnType<typeof vi.fn>
    mockFindFirst.mockImplementation(async ({ where }) => {
      const hit = overlap.find((h) => where.payeeHash.in.includes(h))
      return hit ? { envelopeId: "env-amazon", count: 2 } : null
    })

    const result = await matchByHistory("user-1", "AMZN Mktp US*123")
    expect(result?.envelopeId).toBe("env-amazon")
  })

  it("returns null when no mapping exists", async () => {
    const mockFindFirst = prisma.payeeEnvelopeMapping.findFirst as ReturnType<typeof vi.fn>
    mockFindFirst.mockResolvedValue(null)

    const result = await matchByHistory("user-1", "New Place")
    expect(result).toBeNull()
  })
})

describe("matchEnvelope", () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    mockUserPublicKey()
    vi.stubGlobal("fetch", fetchMock)
    process.env.OPENAI_API_KEY = "test-key-should-never-be-used"
    const aliasFind = prisma.payeeDisplayAlias.findMany as ReturnType<typeof vi.fn>
    aliasFind.mockResolvedValue([])
    const mockFindFirst = prisma.payeeEnvelopeMapping.findFirst as ReturnType<typeof vi.fn>
    mockFindFirst.mockResolvedValue(null)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.OPENAI_API_KEY
  })

  it("makes zero outbound network calls on miss", async () => {
    const result = await matchEnvelope("user-1", "Brand New Merchant LLC")
    expect(result).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe("recordPayeeMapping", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUserPublicKey()
    const upsert = prisma.payeeEnvelopeMapping.upsert as ReturnType<typeof vi.fn>
    upsert.mockResolvedValue({})
  })

  it("upserts a hash for each local match key variant", async () => {
    await recordPayeeMapping("user-1", "Wal-Mart #99", "env-groc")
    const upsert = prisma.payeeEnvelopeMapping.upsert as ReturnType<typeof vi.fn>
    expect(upsert.mock.calls.length).toBeGreaterThan(1)
    const hashes = upsert.mock.calls.map((c) => c[0].where.userId_payeeHash.payeeHash)
    expect(new Set(hashes).size).toBe(hashes.length)
  })
})

describe("recordPayeeAliasAndMapping", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUserPublicKey()
    const upsertMap = prisma.payeeEnvelopeMapping.upsert as ReturnType<typeof vi.fn>
    upsertMap.mockResolvedValue({})
    const upsertAlias = prisma.payeeDisplayAlias.upsert as ReturnType<typeof vi.fn>
    upsertAlias.mockResolvedValue({})
  })

  it("persists alias and mapping hashes for source and canonical payees", async () => {
    await recordPayeeAliasAndMapping("user-1", "AMZN MKTP", "Amazon", "env-1")
    expect(prisma.payeeDisplayAlias.upsert).toHaveBeenCalled()
    expect(prisma.payeeEnvelopeMapping.upsert).toHaveBeenCalled()
  })
})

describe("envelope-matcher module", () => {
  it("does not import OpenAI helpers", async () => {
    const fs = await import("node:fs/promises")
    const src = await fs.readFile(new URL("../envelope-matcher.ts", import.meta.url), "utf8")
    expect(src).not.toMatch(/openai/i)
    expect(src).not.toMatch(/matchByLLM/)
  })
})