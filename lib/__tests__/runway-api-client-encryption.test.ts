// @vitest-environment node
import { webcrypto } from "node:crypto"
import { beforeAll, describe, expect, it } from "vitest"
import {
  buildEncryptedLoanWriteBody,
  buildEncryptedPlanPutBody,
  buildEncryptedSalePatchBody,
  buildEncryptedSaleWriteBody,
} from "@/lib/runway-api-client"
import { decryptClientPayload } from "@/lib/client-encrypted-payload"
import { deriveAsymmetricSeed, generateKeyPairFromSeed } from "@/lib/crypto"
import type { RunwayPlanResponse } from "@/lib/runway-ui"

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

describe("runway-api-client encrypted write bodies", () => {
  let publicKey: Uint8Array
  let secretKey: Uint8Array

  beforeAll(async () => {
    const seed = await deriveAsymmetricSeed("runway-api-client", "salt")
    const pair = generateKeyPairFromSeed(seed)
    publicKey = pair.publicKey
    secretKey = pair.secretKey
  })

  it("buildEncryptedPlanPutBody sends only public fields plus ciphertext", () => {
    const plan: RunwayPlanResponse = {
      phase: "runway",
      horizonMonths: 24,
      dipResponse: "cut",
      btcSharePreference: "half",
      borrowStance: "deep_drop",
      quitDate: "2027-06-01",
      runwayIncomeUsd: 8000,
      livingBaselineOverrideUsd: null,
      inflationRateYear: 0.05,
      stressPercent: 0.5,
      growthRateYear: null,
      editedCashFloorUsd: null,
      editedBorrowCapFraction: null,
      cashOverrideUsd: 12_000,
      bitcoinOverrideSats: 50_000_000,
      plannedLines: [
        { id: "l1", group: "other", label: "Rent", monthlyUsd: 2000, mode: "add" },
      ],
      scenarios: [],
      envelopePriorities: {},
      checkupOpenedMonthKey: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    }

    const body = buildEncryptedPlanPutBody(plan, { cashOverrideUsd: 15_000 }, publicKey)
    expect(body.encryptionVersion).toBe(1)
    expect(typeof body.encryptedPayload).toBe("string")
    expect(body).not.toHaveProperty("runwayIncomeUsd")
    expect(body).not.toHaveProperty("plannedLines")
    expect(body).not.toHaveProperty("cashOverrideUsd")
    expect(body.phase).toBe("runway")

    const secrets = decryptClientPayload<{ cashOverrideUsd: number }>(
      body.encryptedPayload as string,
      secretKey,
    )
    expect(secrets.cashOverrideUsd).toBe(15_000)
  })

  it("buildEncryptedLoanWriteBody omits plaintext loan fields", () => {
    const body = buildEncryptedLoanWriteBody(
      {
        label: "Strike loan",
        principalUsd: 5000,
        aprFraction: 0.1,
        openedOn: "2026-01-01",
        maturityOn: "2027-01-01",
        collateralSats: 10_000_000,
        lenderSellPriceUsd: 100_000,
        payoffStyle: "accrued",
        maturityBillOverrideUsd: null,
        status: "open",
      },
      publicKey,
    )
    expect(body.encryptionVersion).toBe(1)
    expect(body).not.toHaveProperty("principalUsd")
    expect(body).not.toHaveProperty("label")
    expect(body.status).toBe("open")
    const secrets = decryptClientPayload<{ label: string }>(
      body.encryptedPayload as string,
      secretKey,
    )
    expect(secrets.label).toBe("Strike loan")
  })

  it("buildEncryptedSaleWriteBody omits plaintext sale amounts", () => {
    const body = buildEncryptedSaleWriteBody(
      {
        sats: 2_000_000,
        markPriceUsd: 95_000,
        proceedsUsd: null,
        linkedTransactionId: null,
        status: "sent",
      },
      publicKey,
    )
    expect(body).not.toHaveProperty("sats")
    expect(body).not.toHaveProperty("markPriceUsd")
    expect(body).not.toHaveProperty("proceedsUsd")
    const secrets = decryptClientPayload<{ sats: number }>(
      body.encryptedPayload as string,
      secretKey,
    )
    expect(secrets.sats).toBe(2_000_000)
  })

  it("buildEncryptedSalePatchBody merges sale state into ciphertext only", () => {
    const body = buildEncryptedSalePatchBody(
      {
        sats: 1_000_000,
        markPriceUsd: 90_000,
        proceedsUsd: null,
        linkedTransactionId: null,
        status: "sent",
      },
      { status: "cash_on_the_way", proceedsUsd: 850 },
      publicKey,
    )
    expect(body.status).toBe("cash_on_the_way")
    expect(body).not.toHaveProperty("proceedsUsd")
    const secrets = decryptClientPayload<{ proceedsUsd: number | null; status?: string }>(
      body.encryptedPayload as string,
      secretKey,
    )
    expect(secrets.proceedsUsd).toBe(850)
  })
})