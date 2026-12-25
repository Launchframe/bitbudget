import type { Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
import { WalletError } from "@/lib/wallet/server/config"
import { passphraseLockDetails } from "@/lib/wallet/server/passphrase-lock"

const WINDOW_MS = 15 * 60 * 1000
const MAX_FAILURES = 5
const LOCKOUT_MS = 30 * 60 * 1000

function throwPassphraseLocked(unlockAtMs: number) {
  throw new WalletError(429, "passphrase-locked", passphraseLockDetails(unlockAtMs))
}

export async function assertPassphraseAttemptsAllowed(userId: string, walletId: string) {
  const cosigner = await prisma.walletCosigner.findFirst({
    where: { walletId, wallet: { userId } },
    select: { passphraseLockedUntil: true, passphraseFailCount: true, passphraseWindowStart: true },
  })
  if (!cosigner) throw new WalletError(404, "wallet-not-found")
  const now = Date.now()
  if (cosigner.passphraseLockedUntil && cosigner.passphraseLockedUntil.getTime() > now) {
    throwPassphraseLocked(cosigner.passphraseLockedUntil.getTime())
  }
  if (
    cosigner.passphraseWindowStart &&
    cosigner.passphraseFailCount >= MAX_FAILURES &&
    cosigner.passphraseWindowStart.getTime() + WINDOW_MS > now
  ) {
    throwPassphraseLocked(cosigner.passphraseWindowStart.getTime() + WINDOW_MS)
  }
}

export async function recordPassphraseSuccess(tx: Prisma.TransactionClient, walletId: string) {
  await tx.walletCosigner.updateMany({
    where: { walletId },
    data: {
      passphraseFailCount: 0,
      passphraseLockedUntil: null,
      passphraseWindowStart: null,
    },
  })
}

export async function recordPassphraseFailure(userId: string, walletId: string) {
  const now = new Date()
  const cosigner = await prisma.walletCosigner.findFirst({
    where: { walletId, wallet: { userId } },
    select: { passphraseFailCount: true, passphraseWindowStart: true },
  })
  if (!cosigner) return
  const windowStart = cosigner.passphraseWindowStart
  const inWindow = windowStart && now.getTime() - windowStart.getTime() < WINDOW_MS
  const nextCount = inWindow ? cosigner.passphraseFailCount + 1 : 1
  const lockedUntil = nextCount >= MAX_FAILURES ? new Date(now.getTime() + LOCKOUT_MS) : null
  await prisma.walletCosigner.updateMany({
    where: { walletId, wallet: { userId } },
    data: {
      passphraseFailCount: nextCount,
      passphraseWindowStart: inWindow ? windowStart : now,
      passphraseLockedUntil: lockedUntil,
    },
  })
  if (lockedUntil) throwPassphraseLocked(lockedUntil.getTime())
}