// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { webcrypto } from "node:crypto"
import type { PayeeDisplayAlias } from "@prisma/client"
import {
  encryptFieldAsymmetric,
  generateKeyPairFromSeed,
  generatePrivacyKey,
  looksLikeAsymmetricCiphertext,
  uint8ToHex,
} from "@/lib/crypto"
import {
  legacyPayeeAliasLookupKey,
  payeeAliasLookupKey,
  preparePayeeAliasUpsertBody,
} from "@/lib/payee-alias-storage"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/db", () => ({
  prisma: {
    payeeDisplayAlias: {
      findMany: vi.fn(),
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { DELETE, GET, POST } from "@/app/api/payee-aliases/route"

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

describe("payee-aliases API integration", () => {
  const userId = "user_alias"
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue({ user: { id: userId } } as never)
  })

  async function encryptedBody() {
    const privacyKey = generatePrivacyKey()
    const { publicKey } = generateKeyPairFromSeed(privacyKey)
    const encrypt = async (p: string) => encryptFieldAsymmetric(p, publicKey)
    const body = await preparePayeeAliasUpsertBody("TARGET T-1234", "Target", encrypt, privacyKey)
    return { body, privacyKey }
  }

  it("persists encrypted alias bodies without plaintext canonical payee", async () => {
    const { body, privacyKey } = await encryptedBody()

    vi.mocked(prisma.payeeDisplayAlias.deleteMany).mockResolvedValue({ count: 0 })
    vi.mocked(prisma.payeeDisplayAlias.upsert).mockResolvedValue({
      id: "alias_1",
      userId,
      sourceLookupKey: body.sourceLookupKey,
      sourceNormalized: body.sourceNormalized,
      canonicalPayee: body.canonicalPayee,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as PayeeDisplayAlias)

    const response = await POST(
      new NextRequest("http://localhost/api/payee-aliases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    )

    expect(response.status).toBe(201)
    const upsertArg = vi.mocked(prisma.payeeDisplayAlias.upsert).mock.calls[0]![0]
    expect(looksLikeAsymmetricCiphertext(upsertArg.create!.canonicalPayee)).toBe(true)
    expect(upsertArg.create!.canonicalPayee).not.toBe("Target")
    expect(upsertArg.create!.sourceLookupKey).toBe(
      payeeAliasLookupKey("target t-1234", uint8ToHex(privacyKey)),
    )
  })

  it("rejects plaintext alias writes", async () => {
    const response = await POST(
      new NextRequest("http://localhost/api/payee-aliases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceLabel: "WM",
          canonicalPayee: "Walmart",
        }),
      }),
    )
    expect(response.status).toBe(400)
    expect(prisma.payeeDisplayAlias.upsert).not.toHaveBeenCalled()
  })

  it("rejects unauthenticated POST", async () => {
    vi.mocked(auth).mockResolvedValue(null as never)
    const { body } = await encryptedBody()
    const response = await POST(
      new NextRequest("http://localhost/api/payee-aliases", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    )
    expect(response.status).toBe(401)
  })

  it("deletes legacy leg: row when saving encrypted alias", async () => {
    const { body } = await encryptedBody()
    vi.mocked(prisma.payeeDisplayAlias.deleteMany).mockResolvedValue({ count: 1 })
    vi.mocked(prisma.payeeDisplayAlias.upsert).mockResolvedValue({
      id: "alias_1",
      userId,
      sourceLookupKey: body.sourceLookupKey,
      sourceNormalized: body.sourceNormalized,
      canonicalPayee: body.canonicalPayee,
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    await POST(
      new NextRequest("http://localhost/api/payee-aliases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    )

    expect(prisma.payeeDisplayAlias.deleteMany).toHaveBeenCalledWith({
      where: {
        userId,
        sourceLookupKey: legacyPayeeAliasLookupKey("target t-1234"),
      },
    })
  })

  it("enforces DELETE ownership", async () => {
    vi.mocked(prisma.payeeDisplayAlias.deleteMany).mockResolvedValue({ count: 0 })
    const response = await DELETE(
      new NextRequest("http://localhost/api/payee-aliases?id=other-users-alias"),
    )
    expect(response.status).toBe(404)
    expect(prisma.payeeDisplayAlias.deleteMany).toHaveBeenCalledWith({
      where: { id: "other-users-alias", userId },
    })
  })

  it("GET returns stored ciphertext blobs unchanged", async () => {
    vi.mocked(prisma.payeeDisplayAlias.findMany).mockResolvedValue([
      {
        id: "a1",
        userId,
        sourceLookupKey: "bbk1:0123456789abcdef0123456789abcdef",
        sourceNormalized: "cipher-src",
        canonicalPayee: "cipher-can",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ])

    const response = await GET()
    expect(response.status).toBe(200)
    const json = await response.json()
    expect(json[0]).toMatchObject({
      id: "a1",
      sourceNormalized: "cipher-src",
      canonicalPayee: "cipher-can",
    })
  })
})