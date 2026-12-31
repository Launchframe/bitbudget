import { beforeAll, describe, expect, it } from "vitest"
import {
  clearOfflineDb,
  enqueuePendingCreate,
  isBrowserOffline,
  listPendingMutations,
  shouldQueueMutation,
} from "@/lib/offline-queue"

describe("offline-queue helpers", () => {
  it("shouldQueueMutation returns true for TypeError (network failure)", () => {
    expect(shouldQueueMutation(new TypeError("Failed to fetch"))).toBe(true)
  })

  it("shouldQueueMutation returns false for generic errors", () => {
    expect(shouldQueueMutation(new Error("HTTP 500"))).toBe(false)
  })

  it("isBrowserOffline is false when navigator is undefined (SSR/tests)", () => {
    expect(isBrowserOffline()).toBe(false)
  })
})

/**
 * @vitest-environment jsdom
 */
describe("clearOfflineDb", () => {
  beforeAll(async () => {
    await import("fake-indexeddb/auto")
  })

  it("deletes queued mutations for the user", async () => {
    const userId = "user-clear-offline-test"
    await enqueuePendingCreate(userId, "client-1", {
      date: "2025-01-01",
      payee: "Test",
      amount: 1,
      type: "expense",
      envelopeId: "env1",
      tags: [],
      notes: null,
      satsAmount: null,
      recurringId: null,
    })
    expect(await listPendingMutations(userId)).toHaveLength(1)

    await clearOfflineDb(userId)

    expect(await listPendingMutations(userId)).toHaveLength(0)
  })
})