// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

const KEY_B64 = Buffer.alloc(32, 9).toString("base64")

const findMany = vi.fn()
const update = vi.fn()

vi.mock("@/lib/db", () => ({
  prisma: {
    connectedEmailAccount: {
      findMany,
      update,
      create: vi.fn(),
    },
  },
}))

vi.mock("@/lib/app-token-encrypt", () => ({
  encryptOAuthTokenAtRest: vi.fn((v: string) => `enc:v1:${v}`),
  decryptOAuthTokenAtRest: vi.fn((v: string) =>
    v.startsWith("enc:v1:") ? v.slice("enc:v1:".length) : v,
  ),
  isAppDataEncryptionKeyConfigured: vi.fn(() => true),
  looksLikeAppEncryptedToken: vi.fn((v: string) => v.startsWith("enc:v1:")),
}))

describe("connected-email-account-crypto", () => {
  beforeEach(() => {
    process.env.APP_DATA_ENCRYPTION_KEY = KEY_B64
    vi.clearAllMocks()
    findMany.mockResolvedValue([])
    update.mockResolvedValue({})
  })

  it("encrypts tokens before persistence", async () => {
    const { encryptConnectedEmailTokensForWrite } = await import("@/lib/connected-email-account-crypto")
    const row = encryptConnectedEmailTokensForWrite({
      accessToken: "access",
      refreshToken: "refresh",
    })
    expect(row.accessToken).toBe("enc:v1:access")
    expect(row.refreshToken).toBe("enc:v1:refresh")
  })

  it("decrypts stored tokens on read", async () => {
    const { decryptConnectedEmailTokensFromRow } = await import("@/lib/connected-email-account-crypto")
    const plain = decryptConnectedEmailTokensFromRow({
      accessToken: "enc:v1:access",
      refreshToken: "enc:v1:refresh",
    })
    expect(plain.accessToken).toBe("access")
    expect(plain.refreshToken).toBe("refresh")
  })

  it("backfill queries only plaintext token rows in stable order", async () => {
    const { backfillPlaintextConnectedEmailTokens, plaintextConnectedEmailTokenWhere } =
      await import("@/lib/connected-email-account-crypto")
    findMany.mockResolvedValue([
      { id: "a1", accessToken: "plain-access", refreshToken: null },
    ])

    await backfillPlaintextConnectedEmailTokens(50)

    expect(findMany).toHaveBeenCalledWith({
      where: plaintextConnectedEmailTokenWhere(),
      orderBy: { id: "asc" },
      take: 50,
    })
    const where = findMany.mock.calls[0]![0].where as {
      OR: unknown[]
    }
    expect(where.OR).toHaveLength(2)
    expect(update).toHaveBeenCalledTimes(1)
  })

  it("backfill returns 0 without querying when APP_DATA_ENCRYPTION_KEY is unset", async () => {
    const { isAppDataEncryptionKeyConfigured } = await import("@/lib/app-token-encrypt")
    vi.mocked(isAppDataEncryptionKeyConfigured).mockReturnValue(false)
    const { backfillPlaintextConnectedEmailTokens } = await import("@/lib/connected-email-account-crypto")

    const n = await backfillPlaintextConnectedEmailTokens()
    expect(n).toBe(0)
    expect(findMany).not.toHaveBeenCalled()
  })

  it("updateConnectedEmailAccountTokens omits refreshToken when not provided", async () => {
    const { updateConnectedEmailAccountTokens } = await import("@/lib/connected-email-account-crypto")
    await updateConnectedEmailAccountTokens("acct-1", { accessToken: "new-access" })
    const data = update.mock.calls[0]![0].data as Record<string, unknown>
    expect(data.accessToken).toBe("enc:v1:new-access")
    expect(data).not.toHaveProperty("refreshToken")
  })

  it("updateConnectedEmailAccountTokens can clear refreshToken when explicitly null", async () => {
    const { updateConnectedEmailAccountTokens } = await import("@/lib/connected-email-account-crypto")
    await updateConnectedEmailAccountTokens("acct-1", {
      accessToken: "new-access",
      refreshToken: null,
    })
    const data = update.mock.calls[0]![0].data as Record<string, unknown>
    expect(data.refreshToken).toBeNull()
  })
})