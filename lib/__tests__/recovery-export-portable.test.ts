// @vitest-environment node
import { describe, expect, it } from "vitest"
import { buildDecryptedPortableDownload } from "@/lib/recovery-export-portable"
import type { RecoveryBundleEnvelope } from "@/lib/recovery-export"

const bundleStub = {
  exportedAt: "2026-01-01T00:00:00.000Z",
  privacyTier: "standard",
  categories: ["transactions"],
} as Pick<RecoveryBundleEnvelope, "exportedAt" | "privacyTier" | "categories">

describe("buildDecryptedPortableDownload", () => {
  it("returns empty CSV with header when format is csv and there are zero transactions", () => {
    const result = buildDecryptedPortableDownload({
      format: "csv",
      stamp: "2026-01-01",
      bundle: bundleStub as RecoveryBundleEnvelope,
      decrypted: { transactions: [] },
      envelopeNameById: new Map(),
    })
    expect(result.mime).toBe("text/csv")
    expect(result.filename).toMatch(/\.csv$/)
    expect(result.body.startsWith("type,date,payee")).toBe(true)
    expect(result.body.trimEnd().split("\r\n")).toHaveLength(1)
  })
})