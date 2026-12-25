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
    pendingBtcSale: {
      findMany: vi.fn(),
      create: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
  },
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { GET, POST, PATCH } from "@/app/api/runway/pending-sales/route"

const userId = "user-1"

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

function encSaleSecrets(publicKey: Uint8Array, secrets: Record<string, unknown>) {
  return {
    encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION,
    encryptedPayload: encryptFieldAsymmetric(JSON.stringify(secrets), publicKey),
  }
}

describe("runway pending-sales API", () => {
  let publicKey: Uint8Array

  beforeAll(async () => {
    const seed = await deriveAsymmetricSeed("pending-sales-route", "salt")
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

  it("GET omits plaintext sale fields when row is client-encrypted", async () => {
    vi.mocked(prisma.pendingBtcSale.findMany).mockResolvedValue([
      {
        id: "sale-1",
        status: "sent",
        sats: BigInt(0),
        markPriceUsd: new Prisma.Decimal(0),
        proceedsUsd: null,
        linkedTransactionId: null,
        encryptionVersion: 1,
        encryptedPayload: "enc",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      },
    ] as never)

    const res = await GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.sales[0]).toMatchObject({
      id: "sale-1",
      status: "sent",
      encryptionVersion: 1,
      encryptedPayload: "enc",
    })
    expect(body.sales[0]).not.toHaveProperty("sats")
  })

  it("POST stores ciphertext and zeroes legacy columns", async () => {
    const enc = encSaleSecrets(publicKey, {
      sats: 2_000_000,
      markPriceUsd: 100_000,
      proceedsUsd: null,
      linkedTransactionId: null,
    })
    vi.mocked(prisma.pendingBtcSale.create).mockResolvedValue({
      id: "sale-new",
      status: "sent",
      sats: BigInt(0),
      markPriceUsd: new Prisma.Decimal(0),
      proceedsUsd: null,
      linkedTransactionId: null,
      encryptionVersion: 1,
      encryptedPayload: enc.encryptedPayload,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)

    const res = await POST(
      new NextRequest("http://localhost/api/runway/pending-sales", {
        method: "POST",
        body: JSON.stringify({ status: "sent", ...enc }),
        headers: { "Content-Type": "application/json" },
      }),
    )
    expect(res.status).toBe(201)
    const data = vi.mocked(prisma.pendingBtcSale.create).mock.calls[0]![0]!.data as Record<
      string,
      unknown
    >
    expect(data.encryptionVersion).toBe(1)
    expect(data.encryptedPayload).toBe(enc.encryptedPayload)
    expect(data.sats).toBe(BigInt(0))
    expect(Number(data.markPriceUsd as Prisma.Decimal)).toBe(0)
  })

  it("PATCH updates encrypted payload and zeroes touched legacy columns", async () => {
    vi.mocked(prisma.pendingBtcSale.findFirst).mockResolvedValue({
      id: "sale-1",
      userId,
      status: "sent",
      sats: BigInt(0),
      markPriceUsd: new Prisma.Decimal(0),
      proceedsUsd: null,
      linkedTransactionId: null,
      encryptionVersion: 1,
      encryptedPayload: "old",
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)

    const enc = encSaleSecrets(publicKey, {
      sats: 2_000_000,
      markPriceUsd: 100_000,
      proceedsUsd: 1900,
      linkedTransactionId: null,
    })

    vi.mocked(prisma.pendingBtcSale.update).mockResolvedValue({
      id: "sale-1",
      status: "cash_on_the_way",
      sats: BigInt(0),
      markPriceUsd: new Prisma.Decimal(0),
      proceedsUsd: null,
      linkedTransactionId: null,
      encryptionVersion: 1,
      encryptedPayload: enc.encryptedPayload,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)

    const res = await PATCH(
      new NextRequest("http://localhost/api/runway/pending-sales?id=sale-1", {
        method: "PATCH",
        body: JSON.stringify({
          status: "cash_on_the_way",
          ...enc,
        }),
        headers: { "Content-Type": "application/json" },
      }),
    )
    expect(res.status).toBe(200)
    const update = vi.mocked(prisma.pendingBtcSale.update).mock.calls[0]![0]!.data as Record<
      string,
      unknown
    >
    expect(update.encryptedPayload).toBe(enc.encryptedPayload)
    expect(update.proceedsUsd).toBeNull()
    expect(update.sats).toBe(BigInt(0))
  })

  it("rejects plaintext proceedsUsd on an encryptionVersion 1 row", async () => {
    vi.mocked(prisma.pendingBtcSale.findFirst).mockResolvedValue({
      id: "sale-1",
      userId,
      status: "sent",
      sats: BigInt(0),
      markPriceUsd: new Prisma.Decimal(0),
      proceedsUsd: null,
      linkedTransactionId: null,
      encryptionVersion: 1,
      encryptedPayload: "old",
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)

    const res = await PATCH(
      new NextRequest("http://localhost/api/runway/pending-sales?id=sale-1", {
        method: "PATCH",
        body: JSON.stringify({ status: "linked", proceedsUsd: 1234 }),
        headers: { "Content-Type": "application/json" },
      }),
    )
    expect(res.status).toBe(400)
    expect(prisma.pendingBtcSale.update).not.toHaveBeenCalled()
  })

  it("rejects plaintext POST when user has a public key", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      publicKey: "00".repeat(32),
      privacyTier: "standard",
    } as never)

    const res = await POST(
      new NextRequest("http://localhost/api/runway/pending-sales", {
        method: "POST",
        body: JSON.stringify({ sats: 1, markPriceUsd: 1 }),
        headers: { "Content-Type": "application/json" },
      }),
    )
    expect(res.status).toBe(400)
    expect(prisma.pendingBtcSale.create).not.toHaveBeenCalled()
  })

  it("rejects invalid status on POST", async () => {
    const res = await POST(
      new NextRequest("http://localhost/api/runway/pending-sales", {
        method: "POST",
        body: JSON.stringify({
          status: "linked",
          sats: 1_000_000,
          markPriceUsd: 90_000,
        }),
        headers: { "Content-Type": "application/json" },
      }),
    )
    expect(res.status).toBe(400)
    await expect(res.json()).resolves.toMatchObject({
      error: expect.stringMatching(/status/i),
    })
  })
})