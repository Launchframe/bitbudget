// @vitest-environment node
import { describe, expect, it } from "vitest"
import { isSyntheticOrFutureCreatedAt, resolveSyntheticCreatedAt } from "@/lib/synthetic-created-at"

describe("resolveSyntheticCreatedAt", () => {
  it("returns explicit dates including far-future values", () => {
    const future = new Date("2099-01-01T00:00:00.000Z")
    expect(resolveSyntheticCreatedAt({ explicit: future }).toISOString()).toBe(future.toISOString())
  })

  it("coarsens to UTC midnight", () => {
    const ref = new Date("2026-06-15T18:22:33.000Z")
    const out = resolveSyntheticCreatedAt({ referenceNow: ref, coarsenToUtcDay: true })
    expect(out.toISOString()).toBe("2026-06-15T00:00:00.000Z")
  })

  it("uses syntheticEpochMs when provided", () => {
    const epoch = Date.UTC(2020, 0, 1)
    expect(resolveSyntheticCreatedAt({ syntheticEpochMs: epoch }).getTime()).toBe(epoch)
  })
})

describe("isSyntheticOrFutureCreatedAt", () => {
  it("detects future createdAt relative to reference now", () => {
    const now = new Date("2026-01-01T00:00:00.000Z")
  const future = new Date("2099-01-01T00:00:00.000Z")
    expect(isSyntheticOrFutureCreatedAt(future, now)).toBe(true)
    expect(isSyntheticOrFutureCreatedAt(new Date("2025-01-01T00:00:00.000Z"), now)).toBe(false)
  })
})