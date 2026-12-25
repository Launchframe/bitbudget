// @vitest-environment node
import { webcrypto } from "node:crypto"
import { beforeAll, describe, expect, it } from "vitest"
import type { RecoveryBundleEnvelope } from "@/lib/recovery-export"
import {
  computeRecoveryBundleChecksum,
  createPassphraseWrappedRecoveryExport,
  decryptPortableRecoveryData,
  unwrapPassphraseWrappedRecoveryExport,
  validateRecoveryBundleEnvelope,
  verifyRecoveryBundleChecksum,
} from "@/lib/recovery-export"

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

async function sampleBundle(
  overrides: Partial<RecoveryBundleEnvelope> = {},
): Promise<RecoveryBundleEnvelope> {
  const base = {
    formatVersion: 1 as const,
    privacyTier: "standard",
    exportedAt: "2026-06-01T12:00:00.000Z",
    categories: ["transactions" as const],
    counts: { transactions: 1 },
    data: {
      transactions: [{ id: "t1", encryptedPayload: "v1:ciphertext" }],
    },
  }
  const checksum = await computeRecoveryBundleChecksum(base)
  return { ...base, checksum, ...overrides }
}

describe("recovery-export bundle utilities", () => {
  it("validates format version and checksum for standard and full_e2ee bundles", async () => {
    const standard = await sampleBundle({ privacyTier: "standard" })
    await expect(validateRecoveryBundleEnvelope(standard)).resolves.toBeDefined()
    expect(await verifyRecoveryBundleChecksum(standard)).toBe(true)

    const e2ee = await sampleBundle({
      privacyTier: "full_e2ee",
      data: { transactions: [{ id: "u", encryptedPayload: "v1:x" }] },
    })
    e2ee.checksum = await computeRecoveryBundleChecksum({
      formatVersion: e2ee.formatVersion,
      privacyTier: e2ee.privacyTier,
      exportedAt: e2ee.exportedAt,
      categories: e2ee.categories,
      counts: e2ee.counts,
      data: e2ee.data,
    })
    await expect(validateRecoveryBundleEnvelope(e2ee)).resolves.toBeDefined()
  })

  it("rejects tampered checksum", async () => {
    const bundle = await sampleBundle()
    bundle.checksum = "0".repeat(64)
    expect(await verifyRecoveryBundleChecksum(bundle)).toBe(false)
    await expect(validateRecoveryBundleEnvelope(bundle)).rejects.toThrow(/checksum/i)
  })

  it("passphrase wrap and unwrap round-trip preserves bundle", async () => {
    const bundle = await sampleBundle()
    const password = "export-passphrase-12"
    const wrapped = await createPassphraseWrappedRecoveryExport(bundle, password)
    expect(wrapped.kind).toBe("passphrase-wrapped-recovery-bundle")
    const json = JSON.stringify(wrapped)
    expect(json).not.toContain("privateKey")
    expect(json).not.toContain("recoverySeed")

    const restored = await unwrapPassphraseWrappedRecoveryExport(wrapped, password)
    expect(restored).toEqual(bundle)
    await expect(validateRecoveryBundleEnvelope(restored)).resolves.toEqual(bundle)
  })

  it("decryptPortableRecoveryData expands ciphertext transaction rows client-side", async () => {
    const { deriveAsymmetricSeed, encryptFieldAsymmetric, generateKeyPairFromSeed } = await import(
      "@/lib/crypto",
    )
    const seed = await deriveAsymmetricSeed("recovery-export-test", "salt")
    const { publicKey, secretKey } = generateKeyPairFromSeed(seed)
    const secret = {
      envelopeId: "env1",
      type: "expense",
      tags: [],
      source: "manual",
      payee: "Coffee",
      notes: null,
      amount: 4.5,
      date: "2026-01-15",
    }
    const encPayload = encryptFieldAsymmetric(JSON.stringify(secret), publicKey)

    const bundle = await sampleBundle({
      privacyTier: "full_e2ee",
      data: {
        transactions: [
          {
            id: "uuid-tx",
            encryptedPayload: encPayload,
            encryptionVersion: 1,
          },
        ],
      },
    })
    bundle.checksum = await computeRecoveryBundleChecksum({
      formatVersion: bundle.formatVersion,
      privacyTier: bundle.privacyTier,
      exportedAt: bundle.exportedAt,
      categories: bundle.categories,
      counts: bundle.counts,
      data: bundle.data,
    })

    const decrypted = await decryptPortableRecoveryData(bundle, secretKey)
    expect(decrypted.transactions?.[0]).toMatchObject({
      id: "uuid-tx",
      payee: "Coffee",
      amount: 4.5,
      date: "2026-01-15",
    })
  })

  it("decryptPortableRecoveryData preserves every selected category in output", async () => {
    const { RECOVERY_EXPORT_CATEGORIES } = await import("@/lib/recovery-export-categories")
    const bundle = await sampleBundle({
      categories: [...RECOVERY_EXPORT_CATEGORIES],
      counts: Object.fromEntries(RECOVERY_EXPORT_CATEGORIES.map((c) => [c, 1])) as never,
      data: {
        transactions: [],
        pending_transactions: [],
        budgeting: {
          envelopes: [{ id: "e1", name: "Groceries" }],
          tags: [{ id: "tag1", name: "food" }],
          recurringTransactions: [],
          savingsGoals: [],
          envelopeFundingBatches: [],
          recurringFundingRules: [],
        },
        aliases_shortcuts: {
          payeeDisplayAliases: [{ id: "a1", canonicalPayee: "Walmart" }],
          transactionShortcuts: [],
        },
        runway: {
          runwayPlan: { id: "rp1", phase: "buildup" },
          btcLoans: [],
          pendingBtcSales: [],
          runwayJournalEntries: [],
        },
        connected_banks: {
          plaidItems: [{ id: "pi1", institutionName: "Insecure Bank", accounts: [] }],
        },
      },
    })
    bundle.checksum = await computeRecoveryBundleChecksum({
      formatVersion: bundle.formatVersion,
      privacyTier: bundle.privacyTier,
      exportedAt: bundle.exportedAt,
      categories: bundle.categories,
      counts: bundle.counts,
      data: bundle.data,
    })

    const { deriveAsymmetricSeed, generateKeyPairFromSeed } = await import("@/lib/crypto")
    const seed = await deriveAsymmetricSeed("recovery-all-cats", "salt")
    const { secretKey } = generateKeyPairFromSeed(seed)

    const decrypted = await decryptPortableRecoveryData(bundle, secretKey)
    expect(decrypted.budgeting?.envelopes).toHaveLength(1)
    expect(decrypted.aliases_shortcuts?.payeeDisplayAliases).toHaveLength(1)
    expect(decrypted.runway?.runwayPlan).toMatchObject({ phase: "buildup" })
    expect(decrypted.connected_banks?.plaidItems?.[0]).toMatchObject({
      institutionName: "Insecure Bank",
    })
    expect(decrypted.transactions).toEqual([])
    expect(decrypted.pending_transactions).toEqual([])
  })

  it("decrypts mixed plaintext and ciphertext standard-tier payees without throwing", async () => {
    const { deriveAsymmetricSeed, encryptFieldAsymmetric, generateKeyPairFromSeed } = await import(
      "@/lib/crypto",
    )
    const seed = await deriveAsymmetricSeed("recovery-mixed-payee", "salt")
    const { publicKey, secretKey } = generateKeyPairFromSeed(seed)
    const encPayee = encryptFieldAsymmetric("Encrypted Shop", publicKey)

    const bundle = await sampleBundle({
      privacyTier: "standard",
      categories: ["transactions", "pending_transactions"],
      data: {
        transactions: [
          { id: "t-plain", payee: "Plaintext Plaid Payee", amount: 1, type: "expense" },
          { id: "t-enc", payee: encPayee, amount: 2, type: "expense", notes: null },
        ],
        pending_transactions: [
          { id: "p-plain", payee: "Plain Pending", amount: 3 },
        ],
      },
    })
    bundle.checksum = await computeRecoveryBundleChecksum({
      formatVersion: bundle.formatVersion,
      privacyTier: bundle.privacyTier,
      exportedAt: bundle.exportedAt,
      categories: bundle.categories,
      counts: bundle.counts,
      data: bundle.data,
    })

    const decrypted = await decryptPortableRecoveryData(bundle, secretKey)
    expect(decrypted.transactions?.[0]).toMatchObject({ payee: "Plaintext Plaid Payee" })
    expect(decrypted.transactions?.[1]).toMatchObject({ payee: "Encrypted Shop" })
    expect(decrypted.pending_transactions?.[0]).toMatchObject({ payee: "Plain Pending" })
  })
})