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
})