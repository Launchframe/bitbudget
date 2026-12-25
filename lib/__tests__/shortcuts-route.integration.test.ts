// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { webcrypto } from "node:crypto"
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

    vi.mocked(prisma.transactionShortcut.create).mockImplementation(async ({ data }) => ({
      id: "sc1",
      userId,
      payee: data.payee as string,
      defaultAmount: data.defaultAmount as number | null,
      envelopeId: data.envelopeId as string,
      label: (data.label as string | null) ?? null,
      usageCount: 0,
      createdAt: new Date(),
    }))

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
    expect(looksLikeAsymmetricCiphertext(createArg.payee as string)).toBe(true)
    expect(createArg.payee).not.toBe("Weekly Rent")
    expect(looksLikeAsymmetricCiphertext(createArg.label as string)).toBe(true)
  })
})