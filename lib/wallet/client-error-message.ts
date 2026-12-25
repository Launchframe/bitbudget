import { WalletClientError } from "@/lib/wallet/client-http"

function formatRetry(error: WalletClientError): string | null {
  if (error.code !== "passphrase-locked") return null
  const seconds = error.retryAfterSeconds
  if (seconds !== undefined) {
    if (seconds < 120) return `Try again in ${seconds} seconds.`
    const minutes = Math.ceil(seconds / 60)
    return `Try again in about ${minutes} minute${minutes === 1 ? "" : "s"}.`
  }
  if (error.lockedUntil) {
    const when = new Date(error.lockedUntil)
    if (!Number.isNaN(when.getTime())) return `Try again after ${when.toLocaleString()}.`
  }
  return "Try again later."
}

export function walletClientErrorMessage(error: unknown, copy: Record<string, string>, fallback: string): string {
  if (error instanceof WalletClientError) {
    const retry = formatRetry(error)
    const base = copy[error.code] ?? fallback
    return retry ? `${base} ${retry}` : base
  }
  if (error instanceof Error) return copy[error.message] ?? error.message
  return fallback
}