// @vitest-environment node
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

/** Production code paths that create plaintext Transaction rows must reference a tier guard. */
const GUARDED_PLAINTEXT_WRITE_FILES = [
  "lib/recurring.ts",
  "app/api/import/route.ts",
  "lib/pending-transaction-confirm.ts",
  "lib/envelope-funding.ts",
  "lib/envelope-sweep.ts",
  "lib/rebalance-envelopes.ts",
  "lib/income-import.ts",
  "app/api/recurring/route.ts",
] as const

const GUARD_MARKERS = [
  "guardUserPlaintextTransactionWrite",
  "assertPlaintextTransactionWriteAllowed",
  "userUsesFullE2eeTransactions",
] as const

describe("plaintext Transaction write guard coverage", () => {
  for (const rel of GUARDED_PLAINTEXT_WRITE_FILES) {
    it(`${rel} references a plaintext-write guard for full_e2ee`, () => {
      const text = readFileSync(join(process.cwd(), rel), "utf8")
      expect(text).toMatch(/transaction\.create/)
      const hasGuard = GUARD_MARKERS.some((m) => text.includes(m))
      expect(hasGuard).toBe(true)
    })
  }
})