// @vitest-environment node
import { describe, expect, it } from "vitest"
import {
  apiRowToCachedPlaintext,
  ENCRYPTED_DISPLAY,
  relockCachedRow,
} from "@/lib/txn-cache"

describe("txn-cache relock at rest", () => {
  it("relockCachedRow masks decrypted payee/notes for IndexedDB storage", () => {
    const row = apiRowToCachedPlaintext({
      id: "t1",
      date: "2025-01-01",
      payee: "Secret shop",
      amount: 1,
      type: "expense",
      envelopeId: "e1",
      tags: [],
      notes: "private",
      satsAmount: null,
      recurringId: null,
    })
    expect(row.isDecrypted).toBe(true)
    const locked = relockCachedRow(row)
    expect(locked.isDecrypted).toBe(false)
    expect(locked.payee).toBe(ENCRYPTED_DISPLAY)
    expect(locked.notes).toBe(ENCRYPTED_DISPLAY)
    expect(locked.serverPayee).toBe("Secret shop")
  })
})