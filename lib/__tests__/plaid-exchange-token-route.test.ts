// @vitest-environment node
import { webcrypto } from "node:crypto"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import {
  deriveAsymmetricSeed,
  generateKeyPairFromSeed,
  publicKeyToHex,
} from "@/lib/crypto"

const TEST_KEY_B64 = Buffer.alloc(32, 7).toString("base64")

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    plaidItem: { create: vi.fn() },
    plaidAccount: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}))
vi.mock("@/lib/plaid", () => ({
  plaidClient: {
    itemPublicTokenExchange: vi.fn(),
    accountsGet: vi.fn(),
  },
}))
vi.mock("@/lib/referral", () => ({ activateReferral: vi.fn().mockResolvedValue({ didActivate: false }) }))
vi.mock("@/lib/subscription", () => ({
  requirePremiumOrTrialOrReferralBankLinkPending: vi.fn().mockResolvedValue(true),
  premiumForbiddenResponse: vi.fn(),
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { plaidClient } from "@/lib/plaid"
import { POST } from "@/app/api/plaid/exchange-token/route"

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

function post(body: object) {
  return new Request("http://localhost/api/plaid/exchange-token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as never
}

describe("POST /api/plaid/exchange-token", () => {
  let publicKeyHex: string

  beforeAll(async () => {
    const seed = await deriveAsymmetricSeed("plaid-exchange-test", "salt")
    publicKeyHex = publicKeyToHex(generateKeyPairFromSeed(seed).publicKey)
  })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("PLAID_CLIENT_ID", "id")
    vi.stubEnv("PLAID_SECRET", "secret")
    vi.stubEnv("PLAID_TOKEN_ENCRYPTION_KEY", TEST_KEY_B64)
    vi.stubEnv("NODE_ENV", "test")
    vi.mocked(prisma.$transaction).mockImplementation(async (fn) => fn(prisma as never))
    vi.mocked(auth).mockResolvedValue({ user: { id: "user-1" } } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ publicKey: publicKeyHex } as never)
    vi.mocked(plaidClient.itemPublicTokenExchange).mockResolvedValue({
      data: { access_token: "access-plain", item_id: "item_1" },
    } as never)
    vi.mocked(plaidClient.accountsGet).mockResolvedValue({
      data: {
        accounts: [{ name: "Checking", mask: "1234", type: "depository" }],
      },
    } as never)
    vi.mocked(prisma.plaidItem.create).mockResolvedValue({ id: "pi-1" } as never)
    vi.mocked(prisma.plaidAccount.create).mockResolvedValue({ id: "pa-1" } as never)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("seals institution and account labels to publicKey and AEAD-encrypts accessToken before create", async () => {
    const res = await POST(
      post({ public_token: "ptok", institution: { name: "Chase" } }),
    )
    expect(res.status).toBe(200)
    expect(prisma.$transaction).toHaveBeenCalled()

    const itemData = vi.mocked(prisma.plaidItem.create).mock.calls[0]![0]!.data as {
      institutionName: string
      accessToken: string
    }
    expect(itemData.institutionName).toBeTruthy()
    expect(itemData.institutionName).not.toContain("Chase")
    expect(itemData.accessToken).toMatch(/^enc:v1:/)

    const acctData = vi.mocked(prisma.plaidAccount.create).mock.calls[0]![0]!.data as {
      accountName: string
      mask: string
    }
    expect(acctData.accountName).toBeTruthy()
    expect(acctData.accountName).not.toContain("Checking")
    expect(acctData.mask).toBeTruthy()
    expect(acctData.mask).not.toBe("1234")
  })

  it("fail-closed when publicKey missing but institution name is non-empty without any DB write", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ publicKey: null } as never)
    const res = await POST(
      post({ public_token: "ptok", institution: { name: "Chase" } }),
    )
    expect(res.status).toBe(400)
    expect(prisma.$transaction).not.toHaveBeenCalled()
    expect(prisma.plaidItem.create).not.toHaveBeenCalled()
    expect(prisma.plaidAccount.create).not.toHaveBeenCalled()
  })

  it("fail-closed on malformed publicKey without creating PlaidItem or PlaidAccount rows", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ publicKey: "not-a-valid-encryption-public-key" } as never)
    const res = await POST(
      post({ public_token: "ptok", institution: { name: "Chase" } }),
    )
    expect(res.status).toBe(400)
    expect(prisma.$transaction).not.toHaveBeenCalled()
    expect(prisma.plaidItem.create).not.toHaveBeenCalled()
    expect(prisma.plaidAccount.create).not.toHaveBeenCalled()
  })
})