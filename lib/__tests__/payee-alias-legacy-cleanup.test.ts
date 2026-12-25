// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from "vitest"
import { webcrypto } from "node:crypto"
import {
  encryptFieldAsymmetric,
  generateKeyPairFromSeed,
  generatePrivacyKey,
} from "@/lib/crypto"
import {
  legacyPayeeAliasLookupKey,
  legacyPayeeAliasRowIdsForSource,
  postPayeeAliasUpsert,
  preparePayeeAliasUpsertBody,
  type PayeeAliasApiRow,
} from "@/lib/payee-alias-storage"

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

describe("payee alias legacy cleanup", () => {
  it("POST JSON body contains no plaintext source label fields", async () => {
    const privacyKey = generatePrivacyKey()
    const { publicKey } = generateKeyPairFromSeed(privacyKey)
    const body = await preparePayeeAliasUpsertBody(
      "WM SUPERCENTER",
      "Walmart",
      async (p) => encryptFieldAsymmetric(p, publicKey),
      privacyKey,
    )
    const serialized = JSON.stringify(body)
    expect(serialized).not.toContain("migrationSourceLabel")
    expect(serialized).not.toContain("sourceLabel")
    expect(serialized).not.toContain("WM SUPERCENTER")
  })

  it("deletes legacy leg: row by id after encrypted upsert succeeds", async () => {
    const privacyKey = generatePrivacyKey()
    const { publicKey } = generateKeyPairFromSeed(privacyKey)
    const encrypt = async (p: string) => encryptFieldAsymmetric(p, publicKey)

    const legacyId = "legacy_alias_1"
    const cachedRows: PayeeAliasApiRow[] = [
      {
        id: legacyId,
        sourceLookupKey: legacyPayeeAliasLookupKey("target t-1234"),
        sourceNormalized: "target t-1234",
        canonicalPayee: "Target",
      },
    ]

    const deleteMock = vi.fn()
    vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") {
        return Promise.resolve({
          ok: true,
          status: 201,
          json: async () => ({}),
        }) as ReturnType<typeof fetch>
      }
      if (init?.method === "DELETE") {
        deleteMock(url, init)
        return Promise.resolve({
          ok: true,
          json: async () => ({ ok: true }),
        }) as ReturnType<typeof fetch>
      }
      return Promise.resolve({ ok: false }) as ReturnType<typeof fetch>
    })

    try {
      const res = await postPayeeAliasUpsert(
        "TARGET T-1234",
        "Target",
        {
          encryptForStorage: encrypt,
          withPrivacyKey: async (fn) => fn(privacyKey),
        },
        cachedRows,
      )
      expect(res.ok).toBe(true)
      expect(legacyPayeeAliasRowIdsForSource(cachedRows, "TARGET T-1234")).toEqual([legacyId])
      expect(deleteMock).toHaveBeenCalledWith(
        `/api/payee-aliases?id=${encodeURIComponent(legacyId)}`,
        expect.objectContaining({ method: "DELETE" }),
      )
    } finally {
      vi.unstubAllGlobals()
    }
  })
})