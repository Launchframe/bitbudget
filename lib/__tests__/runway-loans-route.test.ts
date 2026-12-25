// @vitest-environment node
import { webcrypto } from "node:crypto"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { Prisma } from "@prisma/client"
import { CLIENT_PAYLOAD_ENCRYPTION_VERSION } from "@/lib/client-encrypted-payload"
import {
  deriveAsymmetricSeed,
  encryptFieldAsymmetric,
  generateKeyPairFromSeed,
} from "@/lib/crypto"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    btcLoan: {
      findMany: vi.fn(),
      create: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
  },
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { PATCH, POST } from "@/app/api/runway/loans/route"

const userId = "user-1"

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

describe("POST /api/runway/loans encryption guard", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue({ user: { id: userId } } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      publicKey: "00".repeat(32),
      privacyTier: "standard",
    } as never)
  })

  it("rejects plaintext loan create for encrypted users", async () => {
    const res = await POST(
      new NextRequest("http://localhost/api/runway/loans", {
        method: "POST",
        body: JSON.stringify({
          label: "x",
          principalUsd: 1,
          apr: 0.1,
          openedOn: "2026-01-01",
          maturityOn: "2027-01-01",
          collateralSats: 1,
          lenderSellPriceUsd: 1,
          payoffStyle: "accrued",
        }),
        headers: { "Content-Type": "application/json" },
      }),
    )
    expect(res.status).toBe(400)
    expect(prisma.btcLoan.create).not.toHaveBeenCalled()
  })
})

describe("PATCH /api/runway/loans encrypted", () => {
  let publicKey: Uint8Array

  beforeAll(async () => {
    const seed = await deriveAsymmetricSeed("loans-route", "salt")
    publicKey = generateKeyPairFromSeed(seed).publicKey
  })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue({ user: { id: userId } } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      publicKey: null,
      privacyTier: "standard",
    } as never)
  })

  it("stores encryptedPayload and zeroes plaintext loan columns", async () => {
    vi.mocked(prisma.btcLoan.findFirst).mockResolvedValue({
      id: "loan-1",
      userId,
      label: "",
      principalUsd: new Prisma.Decimal(0),
      apr: new Prisma.Decimal(0),
      openedOn: "1970-01-01",
      maturityOn: "1970-01-01",
      collateralSats: BigInt(0),
      lenderSellPriceUsd: new Prisma.Decimal(0),
      payoffStyle: "accrued",
      maturityBillOverrideUsd: null,
      status: "open",
      encryptionVersion: 1,
      encryptedPayload: "old",
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)

    const encryptedPayload = encryptFieldAsymmetric(
      JSON.stringify({
        label: "Rollover",
        principalUsd: 4000,
        aprFraction: 0.12,
        openedOn: "2026-01-01",
        maturityOn: "2027-01-01",
        collateralSats: 5_000_000,
        lenderSellPriceUsd: 80_000,
        payoffStyle: "accrued",
        maturityBillOverrideUsd: null,
      }),
      publicKey,
    )

    vi.mocked(prisma.btcLoan.update).mockResolvedValue({
      id: "loan-1",
      status: "open",
      encryptionVersion: 1,
      encryptedPayload,
      label: "",
      principalUsd: new Prisma.Decimal(0),
      apr: new Prisma.Decimal(0),
      openedOn: "1970-01-01",
      maturityOn: "1970-01-01",
      collateralSats: BigInt(0),
      lenderSellPriceUsd: new Prisma.Decimal(0),
      payoffStyle: "accrued",
      maturityBillOverrideUsd: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)

    const res = await PATCH(
      new NextRequest("http://localhost/api/runway/loans?id=loan-1", {
        method: "PATCH",
        body: JSON.stringify({
          encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION,
          encryptedPayload,
          status: "open",
        }),
        headers: { "Content-Type": "application/json" },
      }),
    )
    expect(res.status).toBe(200)
    const data = vi.mocked(prisma.btcLoan.update).mock.calls[0]![0]!.data as Record<string, unknown>
    expect(data.encryptedPayload).toBe(encryptedPayload)
    expect(data.label).toBe("")
    expect(Number(data.principalUsd as Prisma.Decimal)).toBe(0)
    expect(data).not.toHaveProperty("aprFraction")
  })
})