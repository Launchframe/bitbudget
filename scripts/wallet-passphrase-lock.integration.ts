import { randomBytes } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { prisma } from "@/lib/db"
import { assertPassphraseAttemptsAllowed, recordPassphraseFailure } from "@/lib/wallet/server/passphrase-guard"
import { WalletError } from "@/lib/wallet/server/config"

let userId = ""
let walletId = ""

beforeAll(async () => {
  const url = process.env.WALLET_TEST_DATABASE_URL
  if (!url || url !== process.env.DATABASE_URL || !/^[a-f0-9]{16}$/.test(process.env.WALLET_DATABASE_FIXTURE ?? "")) {
    throw new Error("Use scripts/test-wallet-database.mjs to create an isolated test database")
  }
  const parsed = new URL(url)
  if (parsed.hostname !== "127.0.0.1" || parsed.pathname !== "/wallet_test") throw new Error("Refusing a non-fixture database")
  const user = await prisma.user.create({
    data: { email: `wallet-lock-${process.env.WALLET_DATABASE_FIXTURE}@bitbudget.test`, opportunityCostEnabled: true },
  })
  userId = user.id
  const wallet = await prisma.walletAccount.create({
    data: {
      id: crypto.randomUUID(),
      userId,
      network: "signet",
      status: "ready",
      publicPackage: randomBytes(96),
      outputKey: randomBytes(32),
    },
  })
  walletId = wallet.id
  await prisma.walletCosigner.create({
    data: {
      walletId,
      encryptedShare: randomBytes(64),
      encryptionVersion: 2,
      passphraseFailCount: 0,
    },
  })
})

afterAll(async () => { await prisma.$disconnect() })

describe("passphrase lock integration", () => {
  it("persists lockout and returns retry metadata through the guard", async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-06-01T12:00:00.000Z"))
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      await recordPassphraseFailure(userId, walletId)
    }
    await expect(assertPassphraseAttemptsAllowed(userId, walletId)).resolves.toBeUndefined()
    await expect(recordPassphraseFailure(userId, walletId)).rejects.toMatchObject({
      status: 429,
      code: "passphrase-locked",
      details: { retryAfterSeconds: 1800, lockedUntil: "2026-06-01T12:30:00.000Z" },
    } satisfies Partial<WalletError>)
    await expect(assertPassphraseAttemptsAllowed(userId, walletId)).rejects.toMatchObject({
      code: "passphrase-locked",
      details: { retryAfterSeconds: 1800 },
    })
  } finally {
    vi.useRealTimers()
  }
  })
})