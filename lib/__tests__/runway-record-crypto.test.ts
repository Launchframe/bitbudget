// @vitest-environment node
import { describe, expect, it } from "vitest"
import { Prisma } from "@prisma/client"
import { mergeRunwayPlanRowWithSecrets } from "@/lib/runway-record-crypto"

describe("runway-record-crypto", () => {
  it("mergeRunwayPlanRowWithSecrets reads legacy plaintext columns when encryptionVersion is 0", () => {
    const merged = mergeRunwayPlanRowWithSecrets({
      phase: "buildup",
      horizonMonths: 24,
      dipResponse: "cut",
      btcSharePreference: "half",
      borrowStance: "deep_drop",
      checkupOpenedMonthKey: "2026-01",
      quitDate: "2027-01-01",
      runwayIncomeUsd: new Prisma.Decimal(5000),
      livingBaselineOverrideUsd: null,
      inflationRateYear: new Prisma.Decimal(0.05),
      stressPercent: new Prisma.Decimal(0.5),
      growthRateYear: null,
      editedCashFloorUsd: null,
      editedBorrowCapFraction: null,
      cashOverrideUsd: null,
      bitcoinOverrideSats: null,
      plannedLines: [{ id: "l1", group: "g", label: "Rent", monthlyUsd: 1000, mode: "fixed" }],
      scenarios: [],
      envelopePriorities: {},
      encryptionVersion: 0,
    })
    expect(merged.runwayIncomeUsd).toBe(5000)
    expect(merged.plannedLines).toHaveLength(1)
  })
})