import { IDBFactory } from "fake-indexeddb"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { wrapDeviceShare, type ShareCustodyContext } from "@/lib/wallet/client-custody"
import { createRecoveryPackage } from "@/lib/wallet/recovery-package"
import { openWalletCustodyStore, walletCustodyDatabaseName, type WalletCustodyStore } from "@/lib/wallet/wallet-idb"
import { sealCreationDraft } from "@/lib/wallet/creation-draft"
import { encryptField } from "@/lib/crypto"

let factory: IDBFactory
const stores: WalletCustodyStore[] = []
beforeEach(() => { factory = new IDBFactory() })
afterEach(() => { for (const store of stores.splice(0)) store.close() })

async function open(accountId = "alice") {
  const store = await openWalletCustodyStore(accountId, factory)
  stores.push(store)
  return store
}

async function fixture() {
  const context = {
    accountId: "alice", walletId: "wallet-1", network: "regtest" as const,
    shareFormat: "storage-test-v1", groupPublicKeyHex: "11".repeat(32), publicPackageHex: "abcd",
    policy: { threshold: 2 as const, participants: 3 as const }, derivationContext: "storage-only-fixture",
  }
  const a: ShareCustodyContext = { ...context, participantId: "1", role: "A" }
  const c: ShareCustodyContext = { ...context, participantId: "3", role: "C" }
  const secret = crypto.getRandomValues(new Uint8Array(32))
  const prf = crypto.getRandomValues(new Uint8Array(32))
  try {
    return {
      context,
      envelopes: {
        deviceShare: await wrapDeviceShare({ share: secret, context: a, credentialId: "credential-a", prfOutput: prf }),
        recoveryShare: await createRecoveryPackage({ share: secret, context: c, password: "synthetic-test-password" }),
        optionalDeviceExport: null,
      },
    }
  } finally { secret.fill(0); prf.fill(0) }
}

describe("account-scoped custody storage", () => {
  it("stores one identity for both lineages without operational wrapping keys", async () => {
    const store = await open()
    const input = await fixture()
    const created = await store.createWallet(input)
    expect(created.identity).toEqual({ id: "wallet-1", network: "regtest", lineages: ["sha256d", "blake2b"] })
    expect(await store.getWallet("wallet-1")).toEqual(created)
    expect(JSON.stringify(created)).not.toContain("synthetic-test-password")
    expect(created.envelopes.deviceShare).not.toHaveProperty("wrappingKey")
    expect(created.envelopes.deviceShare).not.toHaveProperty("prfOutput")
    expect(created.envelopes.deviceShare).not.toHaveProperty("share")
    expect(created).not.toHaveProperty("indexer")
  })

  it("does not disclose another account's wallet or accept an account mismatch", async () => {
    const alice = await open()
    const bob = await open("bob")
    const input = await fixture()
    await alice.createWallet(input)
    expect(await bob.getWallet("wallet-1")).toBeNull()
    await expect(bob.createWallet(input)).rejects.toThrow("Wallet account mismatch")
  })

  it("does not reset existing custody on duplicate creation", async () => {
    const store = await open()
    const input = await fixture()
    const original = await store.createWallet(input)
    await expect(store.createWallet(input)).rejects.toThrow("Wallet already exists")
    expect(await store.getWallet("wallet-1")).toEqual(original)
  })

  it("atomically reserves indices across open connections and never rewinds on envelope updates", async () => {
    const first = await open()
    const second = await open()
    const input = await fixture()
    await first.createWallet(input)
    const reservations = await Promise.all([
      first.reserveAddressIndices("wallet-1", "receive"),
      second.reserveAddressIndices("wallet-1", "receive"),
    ])
    expect(reservations.map(result => result.startIndex).sort()).toEqual([0, 1])
    const current = await first.getWallet("wallet-1")
    expect(current?.nextReceiveIndex).toBe(2)
    expect(current?.nextChangeIndex).toBe(0)
    const updated = await first.replaceEnvelopes("wallet-1", current!.revision, input.envelopes)
    expect(updated.nextReceiveIndex).toBe(2)
    await expect(second.replaceEnvelopes("wallet-1", current!.revision, input.envelopes)).rejects.toThrow("Wallet revision conflict")
    expect((await second.reserveAddressIndices("wallet-1", "receive")).startIndex).toBe(2)
    expect((await second.reserveAddressIndices("wallet-1", "change")).startIndex).toBe(0)
  })

  it("persists only an encrypted name and retry body, and cannot mark recovery while DKG is pending", async () => {
    const store = await open()
    const input = await fixture()
    const key = crypto.getRandomValues(new Uint8Array(32))
    const encryptedName = await encryptField("Private wallet label", key)
    const pendingCreation = await sealCreationDraft({ aToBHex: "secret-contribution" }, key, { accountId: "alice", walletId: "wallet-1", credentialId: "credential-a", network: "regtest" })
    const created = await store.createWallet({ ...input, encryptedName, pendingCreation })
    expect(JSON.stringify(created)).not.toContain("Private wallet label")
    expect(JSON.stringify(created)).not.toContain("secret-contribution")
    await expect(store.recordRecoveryVerification("wallet-1", created.revision, new Date().toISOString())).rejects.toThrow("Wallet revision conflict")
    const completed = await store.completeCreation("wallet-1", created.revision)
    expect(completed.pendingCreation).toBeNull()
    expect(completed.context).toEqual(created.context)
    expect(completed.envelopes).toEqual(created.envelopes)
    const verified = await store.recordRecoveryVerification("wallet-1", completed.revision, "2026-09-06T00:00:00.000Z")
    expect(verified.recoveryVerifiedAt).toBe("2026-09-06T00:00:00.000Z")
    // Share C must be purged atomically on verification so Share A and Share C never sit together at rest.
    expect(verified.envelopes.recoveryShare).toBeNull()
    expect(verified.envelopes.deviceShare).toEqual(created.envelopes.deviceShare)
    const reloaded = await store.getWallet("wallet-1")
    expect(reloaded?.envelopes.recoveryShare).toBeNull()
    expect(JSON.stringify(reloaded)).not.toContain(input.envelopes.recoveryShare!.ciphertextHex)
    key.fill(0)
  })

  it("allows removing recoveryShare via replaceEnvelopes and forbids re-inserting it after verification", async () => {
    const store = await open()
    const input = await fixture()
    const created = await store.createWallet(input)
    // Before verification, purgeRecoveryShare refuses so interrupted setup can still resume.
    await expect(store.purgeRecoveryShare("wallet-1")).rejects.toThrow("Recovery must be verified before purging recovery share")
    // replaceEnvelopes permits removing recoveryShare explicitly.
    const cleared = await store.replaceEnvelopes("wallet-1", created.revision, { ...input.envelopes, recoveryShare: null })
    expect(cleared.envelopes.recoveryShare).toBeNull()
    const verified = await store.recordRecoveryVerification("wallet-1", cleared.revision, "2026-09-06T00:00:00.000Z")
    expect(verified.envelopes.recoveryShare).toBeNull()
    // Once verified, re-inserting Share C into IndexedDB is rejected.
    await expect(store.replaceEnvelopes("wallet-1", verified.revision, input.envelopes)).rejects.toThrow("Verified wallet must not retain a recovery share")
    // Replacing device share with recoveryShare: null still works after verification.
    const keptClean = await store.replaceEnvelopes("wallet-1", verified.revision, { ...input.envelopes, recoveryShare: null })
    expect(keptClean.envelopes.recoveryShare).toBeNull()
    // purgeRecoveryShare is an idempotent no-op when already purged.
    const noop = await store.purgeRecoveryShare("wallet-1")
    expect(noop.revision).toBe(keptClean.revision)
  })

  it("scrubs a legacy verified IndexedDB record that still holds a recoveryShare", async () => {
    const store = await open()
    const input = await fixture()
    const created = await store.createWallet(input)
    // Simulate a legacy verified record written before post-verification purging existed.
    const dbName = await walletCustodyDatabaseName("alice")
    await new Promise<void>((resolve, reject) => {
      const req = factory.open(dbName, 1)
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const db = req.result
        const tx = db.transaction("wallets", "readwrite")
        tx.objectStore("wallets").put({ ...created, recoveryVerifiedAt: "2026-09-06T00:00:00.000Z" }, ["alice", "wallet-1"])
        tx.oncomplete = () => { db.close(); resolve() }
        tx.onerror = () => { db.close(); reject(tx.error) }
      }
    })
    const legacy = await store.getWallet("wallet-1")
    expect(legacy?.envelopes.recoveryShare).not.toBeNull()
    const purged = await store.purgeRecoveryShare("wallet-1")
    expect(purged.envelopes.recoveryShare).toBeNull()
    expect(purged.envelopes.deviceShare).toEqual(created.envelopes.deviceShare)
    expect((await store.getWallet("wallet-1"))?.envelopes.recoveryShare).toBeNull()
  })

  it("rejects plaintext or asymmetric transaction-encryption labels rather than saving the wrong format", async () => {
    const store = await open()
    const input = await fixture()
    for (const encryptedName of ["Private wallet", "asym:v1:abc", `${"00".repeat(12)}:${"0".repeat(33)}`]) {
      await expect(store.createWallet({ ...input, encryptedName })).rejects.toThrow("Invalid encrypted wallet name")
    }
    expect(await store.getWallet("wallet-1")).toBeNull()
  })

  it("rejects mismatched envelope context and invalid reservation sizes", async () => {
    const store = await open()
    const input = await fixture()
    await expect(store.createWallet({ ...input, envelopes: { ...input.envelopes, recoveryShare: { ...input.envelopes.recoveryShare, context: { ...input.envelopes.recoveryShare.context, walletId: "other" } } } })).rejects.toThrow("Wallet envelope context mismatch")
    await store.createWallet(input)
    for (const count of [0, -1, 1.5, 10_001]) {
      await expect(store.reserveAddressIndices("wallet-1", "receive", count)).rejects.toThrow("Invalid reservation count")
    }
  })
})
