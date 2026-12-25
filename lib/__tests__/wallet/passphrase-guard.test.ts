import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { assertPassphraseAttemptsAllowed, recordPassphraseFailure } from "@/lib/wallet/server/passphrase-guard"
import { WalletError } from "@/lib/wallet/server/config"

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  updateMany: vi.fn(),
}))

vi.mock("@/lib/db", () => ({
  prisma: {
    walletCosigner: { findFirst: mocks.findFirst, updateMany: mocks.updateMany },
  },
}))

const userId = "user-1"
const walletId = "wallet-1"

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-06-01T12:00:00.000Z"))
})

afterEach(() => {
  vi.useRealTimers()
})

describe("assertPassphraseAttemptsAllowed", () => {
  it("allows when no lock state is present", async () => {
    mocks.findFirst.mockResolvedValue({
      passphraseLockedUntil: null,
      passphraseFailCount: 0,
      passphraseWindowStart: null,
    })
    await expect(assertPassphraseAttemptsAllowed(userId, walletId)).resolves.toBeUndefined()
  })

  it("returns retry metadata while hard lockout is active", async () => {
    mocks.findFirst.mockResolvedValue({
      passphraseLockedUntil: new Date("2026-06-01T12:10:00.000Z"),
      passphraseFailCount: 5,
      passphraseWindowStart: new Date("2026-06-01T11:55:00.000Z"),
    })
    await expect(assertPassphraseAttemptsAllowed(userId, walletId)).rejects.toMatchObject({
      status: 429,
      code: "passphrase-locked",
      details: {
        lockedUntil: "2026-06-01T12:10:00.000Z",
        retryAfterSeconds: 600,
      },
    } satisfies Partial<WalletError>)
  })

  it("returns window-end retry when the failure window is saturated without a hard lock timestamp", async () => {
    mocks.findFirst.mockResolvedValue({
      passphraseLockedUntil: null,
      passphraseFailCount: 5,
      passphraseWindowStart: new Date("2026-06-01T11:50:00.000Z"),
    })
    await expect(assertPassphraseAttemptsAllowed(userId, walletId)).rejects.toMatchObject({
      code: "passphrase-locked",
      details: {
        lockedUntil: "2026-06-01T12:05:00.000Z",
        retryAfterSeconds: 300,
      },
    })
  })
})

describe("recordPassphraseFailure", () => {
  it("sets hard lockout metadata on the fifth failure in a window", async () => {
    mocks.findFirst.mockResolvedValue({
      passphraseFailCount: 4,
      passphraseWindowStart: new Date("2026-06-01T11:58:00.000Z"),
    })
    mocks.updateMany.mockResolvedValue({ count: 1 })
    await expect(recordPassphraseFailure(userId, walletId)).rejects.toMatchObject({
      status: 429,
      code: "passphrase-locked",
      details: {
        lockedUntil: "2026-06-01T12:30:00.000Z",
        retryAfterSeconds: 1800,
      },
    })
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { walletId, wallet: { userId } },
      data: expect.objectContaining({ passphraseFailCount: 5 }),
    })
  })
})