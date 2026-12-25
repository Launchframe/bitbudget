// @vitest-environment node
import { describe, expect, it } from "vitest"
import { compareTransactionsDesc } from "@/lib/data"
import { findDuplicateClusters } from "@/lib/duplicate-clusters"

describe("duplicate clusters with future synthetic createdAt", () => {
  it("sorts cluster oldest-first even when createdAt is far in the future", () => {
    const clusters = findDuplicateClusters([
      {
        id: "newer",
        date: "2026-04-26",
        payee: "Same",
        amount: 10,
        type: "expense",
        envelopeId: "e1",
        tags: [],
        createdAt: "2099-01-01T00:00:00.000Z",
        updatedAt: "2099-01-01T00:00:00.000Z",
      },
      {
        id: "older",
        date: "2026-04-26",
        payee: "Same",
        amount: 10,
        type: "expense",
        envelopeId: "e1",
        tags: [],
        createdAt: "2030-06-01T00:00:00.000Z",
        updatedAt: "2030-06-01T00:00:00.000Z",
      },
    ])
    expect(clusters[0]?.transactions[0]?.id).toBe("older")
  })

  it("sorts by decrypted date before future createdAt tie-break", () => {
    const a = {
      id: "a",
      date: "2026-05-01",
      payee: "x",
      amount: 1,
      type: "expense" as const,
      envelopeId: "e1",
      tags: [],
      createdAt: "2099-01-01T00:00:00.000Z",
      updatedAt: "2099-01-01T00:00:00.000Z",
    }
    const b = {
      id: "b",
      date: "2026-06-01",
      payee: "x",
      amount: 1,
      type: "expense" as const,
      envelopeId: "e1",
      tags: [],
      createdAt: "2000-01-01T00:00:00.000Z",
      updatedAt: "2000-01-01T00:00:00.000Z",
    }
    expect(compareTransactionsDesc(b, a)).toBeLessThan(0)
  })
})