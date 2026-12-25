/**
 * Injectable synthetic `createdAt` for transaction writes (timing-opsec POC).
 * Supports explicit injection, a fixed synthetic epoch, or UTC-day coarsening.
 */

export type SyntheticCreatedAtInput = {
  /** Use this timestamp as-is (including future dates for tests). */
  explicit?: Date
  /** Floor to UTC midnight for the reference instant. */
  coarsenToUtcDay?: boolean
  /** Override reference "now" (tests). */
  referenceNow?: Date
  /** When set, every row uses this fixed epoch (ms). */
  syntheticEpochMs?: number | null
}

function readEnvSyntheticEpochMs(): number | null {
  const raw = process.env.TRANSACTION_SYNTHETIC_CREATED_AT_EPOCH_MS
  if (raw == null || raw.trim() === "") return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

/**
 * Resolve the `createdAt` value to persist for a new transaction row.
 */
export function resolveSyntheticCreatedAt(input: SyntheticCreatedAtInput = {}): Date {
  if (input.explicit instanceof Date && !Number.isNaN(input.explicit.getTime())) {
    return input.explicit
  }

  const envEpoch = input.syntheticEpochMs ?? readEnvSyntheticEpochMs()
  if (envEpoch != null && Number.isFinite(envEpoch)) {
    return new Date(envEpoch)
  }

  const ref = input.referenceNow ?? new Date()
  if (input.coarsenToUtcDay) {
    return new Date(
      Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate()),
    )
  }
  return ref
}

/** True when `createdAt` should not drive product logic (full E2EE synthetic rows). */
export function isSyntheticOrFutureCreatedAt(createdAt: Date, now = new Date()): boolean {
  return createdAt.getTime() > now.getTime()
}