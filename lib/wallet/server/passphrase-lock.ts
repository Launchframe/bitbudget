import type { WalletErrorDetails } from "@/lib/wallet/server/config"

export function passphraseLockDetails(unlockAtMs: number, now = Date.now()): WalletErrorDetails {
  const retryAfterSeconds = Math.max(1, Math.ceil((unlockAtMs - now) / 1000))
  return { lockedUntil: new Date(unlockAtMs).toISOString(), retryAfterSeconds }
}