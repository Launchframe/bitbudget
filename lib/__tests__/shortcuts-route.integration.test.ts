// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { webcrypto } from "node:crypto"
import type { TransactionShortcut } from "@prisma/client"
import {
  encryptFieldAsymmetric,
  generateKeyPairFromSeed,
  generatePrivacyKey,
  looksLikeAsymmetricCiphertext,
} from "@/lib/crypto"
import { prepareShortcutSensitiveFields } from "@/lib/transaction-shortcut-storage"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/db", () => ({
  prisma: {
    envelope: { findFirst: vi.fn() },
    transactionShortcut: { create: vi.fn() },
  },
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { POST } from "@/app/api/shortcuts/route"

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

describe("shortcuts API integration", () => {
  const userId = "user_shortcut"

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue({ user: { id: userId } } as never)
    vi.mocked(prisma.envelope.findFirst).mockResolvedValue({ id: "env1" } as never)
  })

  it("stores encrypted payee from client without persisting plaintext", async () => {
    const privacyKey = generatePrivacyKey()
    const { publicKey } = generateKeyPairFromSeed(privacyKey)
    const encrypt = async (p: string) => encryptFieldAsymmetric(p, publicKey)
    const { payee, label } = await prepareShortcutSensitiveFields(
      "Weekly Rent",
      "Rent",
      encrypt,
    )

    vi.mocked(prisma.transactionShortcut.create).mockResolvedValue({
      id: "sc1",
      userId,
      payee,
      defaultAmount: 1200,
      envelopeId: "env1",
      label,
      usageCount: 0,
      createdAt: new Date(),
    } as TransactionShortcut)

    const response = await POST(
      new NextRequest("http://localhost/api/shortcuts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          payee,
          label,
          envelopeId: "env1",
          defaultAmount: 1200,
        }),
      }),
    )

    expect(response.status).toBe(201)
    const createArg = vi.mocked(prisma.transactionShortcut.create).mock.calls[0]![0].data
    expect(looksLikeAsymmetricCiphertext(createArg.payee)).toBe(true)
    expect(createArg.payee).not.toBe("Weekly Rent")
    expect(looksLikeAsymmetricCiphertext(createArg.label!)).toBe(true)
  })

  it("rejects plaintext payee", async () => {
    const response = await POST(
      new NextRequest("http://localhost/api/shortcuts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          payee: "Plain Payee",
          envelopeId: "env1",
        }),
      }),
    )
    expect(response.status).toBe(400)
    expect(prisma.transactionShortcut.create).not.toHaveBeenCalled()
  })
})