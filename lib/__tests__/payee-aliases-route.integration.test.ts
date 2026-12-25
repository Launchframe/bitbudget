// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { webcrypto } from "node:crypto"
import {
  encryptFieldAsymmetric,
  generateKeyPairFromSeed,
  generatePrivacyKey,
  looksLikeAsymmetricCiphertext,
  uint8ToHex,
} from "@/lib/crypto"
import {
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
import { GET, POST } from "@/app/api/payee-aliases/route"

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

  it("persists encrypted alias bodies without plaintext canonical payee", async () => {
    const privacyKey = generatePrivacyKey()
    const { publicKey } = generateKeyPairFromSeed(privacyKey)
    const encrypt = async (p: string) => encryptFieldAsymmetric(p, publicKey)
    const body = await preparePayeeAliasUpsertBody("TARGET T-1234", "Target", encrypt, privacyKey)
    expect("sourceLookupKey" in body).toBe(true)

    vi.mocked(prisma.payeeDisplayAlias.upsert).mockImplementation(async ({ create }) => ({
      id: "alias_1",
      userId,
      sourceLookupKey: create!.sourceLookupKey as string,
      sourceNormalized: create!.sourceNormalized as string,
      canonicalPayee: create!.canonicalPayee as string,
      createdAt: new Date(),
      updatedAt: new Date(),
    }))

    const response = await POST(
      new NextRequest("http://localhost/api/payee-aliases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    )

    expect(response.status).toBe(201)
    const upsertArg = vi.mocked(prisma.payeeDisplayAlias.upsert).mock.calls[0]![0]
    expect(looksLikeAsymmetricCiphertext(upsertArg.create!.canonicalPayee as string)).toBe(true)
    expect(upsertArg.create!.canonicalPayee).not.toBe("Target")
    expect(upsertArg.create!.sourceLookupKey).toBe(
      payeeAliasLookupKey("target t-1234", uint8ToHex(privacyKey)),
    )
  })

  it("GET returns stored ciphertext blobs unchanged", async () => {
    vi.mocked(prisma.payeeDisplayAlias.findMany).mockResolvedValue([
      {
        id: "a1",
        userId,
        sourceLookupKey: "bbk1:deadbeef",
        sourceNormalized: "cipher-src",
        canonicalPayee: "cipher-can",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ] as never)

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