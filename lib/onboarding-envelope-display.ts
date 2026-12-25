import { openSealedString } from "@/lib/client-sensitive-field"
import { RESERVED_SAVINGS_ENVELOPE_NAME, SYSTEM_ENVELOPE_ROLE_SAVINGS } from "@/lib/constants"

export function decryptEnvelopeNameForDisplay(
  sealedOrPlain: string,
  secretKey: Uint8Array | null,
): string {
  if (!secretKey) return sealedOrPlain
  return openSealedString(sealedOrPlain, secretKey, false)
}

/** Append system Savings row so sync can seal the reserved envelope name. */
export function withSystemSavingsDraftForSync<
  T extends {
    id?: string
    name: string
    color: string
    icon?: string | null
    monthlyAllotment: number
  },
>(
  discretionary: T[],
  serverSavings:
    | { id: string; color: string; icon?: string | null; monthlyAllotment?: number }
    | undefined,
): T[] {
  if (!serverSavings) return discretionary
  if (discretionary.some((d) => d.id === serverSavings.id)) return discretionary
  return [
    ...discretionary,
    {
      id: serverSavings.id,
      name: RESERVED_SAVINGS_ENVELOPE_NAME,
      color: serverSavings.color,
      icon: serverSavings.icon ?? null,
      monthlyAllotment: serverSavings.monthlyAllotment ?? 0,
    } as T,
  ]
}

export function isSystemSavingsServerRow(row: { systemRole?: string | null }): boolean {
  return row.systemRole === SYSTEM_ENVELOPE_ROLE_SAVINGS
}