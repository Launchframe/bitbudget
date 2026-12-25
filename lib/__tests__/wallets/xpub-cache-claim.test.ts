// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { beforeEach, describe, expect, it } from "vitest"
import {
  claimLedgerImportTxid,
  clearWalletDb,
  hasImportedTxid,
  hasImportedTxidAnyWallet,
  recordImportedTxid,
  releaseLedgerImportClaim,
} from "@/lib/wallets/xpub-cache"

const USER = "claim-user"

beforeEach(async () => {
  await clearWalletDb(USER)
})

describe("claimLedgerImportTxid", () => {
  it("grants the first caller and rejects a concurrent global duplicate", async () => {
    const [a, b] = await Promise.all([
      claimLedgerImportTxid(USER, "wallet-a", "TX_RACE", 100),
      claimLedgerImportTxid(USER, "wallet-a", "TX_RACE", 100),
    ])
    expect(new Set([a, b])).toEqual(new Set(["claimed", "already"]))
    expect(await hasImportedTxid(USER, "wallet-a", "TX_RACE")).toBe(true)
    expect(await hasImportedTxidAnyWallet(USER, "TX_RACE")).toBe(true)
  })

  it("blocks a second wallet from claiming the same txid", async () => {
    expect(await claimLedgerImportTxid(USER, "wallet-a", "TX_X", 1)).toBe("claimed")
    expect(await claimLedgerImportTxid(USER, "wallet-b", "TX_X", 1)).toBe("already")
  })

  it("release drops only in-flight claims, not self-transfer skips", async () => {
    await claimLedgerImportTxid(USER, "w1", "TX_FAIL", 10)
    await releaseLedgerImportClaim(USER, "w1", "TX_FAIL")
    expect(await hasImportedTxid(USER, "w1", "TX_FAIL")).toBe(false)

    await recordImportedTxid(USER, {
      walletId: "w1",
      txid: "TX_SELF",
      bitbudgetTxnId: null,
      blockHeight: 5,
      importedAt: new Date().toISOString(),
    })
    await releaseLedgerImportClaim(USER, "w1", "TX_SELF")
    expect(await hasImportedTxid(USER, "w1", "TX_SELF")).toBe(true)
  })

  it("does not release a finalized import after the server id is recorded", async () => {
    await claimLedgerImportTxid(USER, "w1", "TX_OK", 20)
    await recordImportedTxid(USER, {
      walletId: "w1",
      txid: "TX_OK",
      bitbudgetTxnId: "srv-1",
      blockHeight: 20,
      importedAt: new Date().toISOString(),
    })
    await releaseLedgerImportClaim(USER, "w1", "TX_OK")
    expect(await hasImportedTxid(USER, "w1", "TX_OK")).toBe(true)
  })
})